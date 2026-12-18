/**
 * The order service: turns a bag + checkout form into an order.
 *
 * This is the only code that creates orders. It is a plain async function
 * that takes a Payload instance, so the Next.js server action
 * (src/app/(frontend)/checkout/actions.ts) is a thin wrapper around it and
 * the integration tests call it directly (tests/int/orders.int.spec.ts).
 *
 * Nothing from the browser is trusted. The browser sends product IDs,
 * quantities, contact details, the chosen delivery option and the total it
 * displayed; everything else (prices, stock, fees, eligibility) is
 * re-computed here from the database.
 *
 * Steps:
 *   1. validate the form (zod schema shared with the browser); if this
 *      checkout was already turned into an order (double submit), return it,
 *      but only to the same email address (see checkoutTakenByAnotherShopper)
 *   2. check the store is taking orders (Checkout settings), and that this
 *      shopper, their network and the store are within the checkout limits
 *      (src/lib/orders/limits.ts: fake-order spam and stock holds)
 *   3. price the bag from the database; refuse if anything changed
 *   4. check the delivery option applies to this address and bag
 *   5. compute totals; refuse if they differ from what the customer saw
 *   6. reserve stock: one atomic "decrement if enough left" per product
 *   7. create the order (number, secret token, snapshots, totals)
 *   8. hand over to the payment provider (manual in Phase 2)
 *
 * ABOUT ATOMICITY. Payload's SQLite adapter runs without database
 * transactions by default, so steps 6–7 can't be rolled back by the
 * database. Instead, each stock decrement is atomic on its own
 * (`UPDATE ... SET inventory = inventory - n WHERE id = ? AND inventory >= n`)
 * and, if anything after it fails, the decrements already made are added
 * back ("compensation"). The `initTransaction` call below is a no-op on
 * SQLite today, but makes the whole thing a real transaction if the store
 * moves to Postgres (or SQLite transactions are enabled) later.
 */
import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
  type RequiredDataFromCollectionSlug,
} from 'payload'

import type { DeliveryMethod, Order } from '@/payload-types'
import type { CartLine } from '@/lib/cart/cart'
import { loadPricedCart } from '@/lib/cart/load'
import type { PricedLine } from '@/lib/cart/pricing'
import { deliveryFieldErrors, parseCheckout, type FieldErrors } from '@/lib/checkout/schema'
import { checkEligibility, deliveryFee, needsAddress } from '@/lib/delivery'
import { formatPrice } from '@/lib/money'
import { startPaymentFor, type PaymentStart } from '@/lib/payments'
import { availablePaymentMethods, choosePaymentMethod } from '@/lib/payments/options'
import { cardPaymentsAvailable } from '@/lib/payments/stripe/config'
import { normalizeUSPhone } from '@/lib/us'
import {
  checkOrderLimits,
  currentNetwork,
  limitsDisabled,
  recordOrderPlaced,
  type OrderLimits,
} from '@/lib/orders/limits'

export type PlaceOrderErrorCode =
  | 'invalid' // form errors: see fieldErrors
  | 'paused' // the owner paused orders in Checkout settings
  | 'empty_cart'
  | 'cart_changed' // stock, availability or limits changed: review the bag
  | 'total_changed' // the total differs from what the customer saw
  | 'out_of_stock' // someone bought the last one a moment ago
  | 'too_many' // a checkout limit was hit (src/lib/orders/limits.ts)
  | 'already_placed' // this checkout ID already made an order for another email
  | 'error' // anything unexpected (logged)

export type PlaceOrderResult =
  | { ok: true; order: Order; payment: PaymentStart }
  | { ok: false; code: PlaceOrderErrorCode; message: string; fieldErrors?: FieldErrors }

export type PlaceOrderArgs = {
  /** The bag, from the cart cookie. */
  cart: CartLine[]
  /**
   * The shopper's network (IP address, or IPv6 /64) for the per-network order
   * limit. Left out, it is read from the current request's headers (null
   * outside a request, e.g. in the seed script). Tests pass it explicitly.
   */
  network?: string | null
  /** Override the checkout limits (tests). Default: ORDER_LIMITS, or none with CHECKOUT_LIMITS=off. */
  limits?: OrderLimits
  /** The submitted checkout form (FormData from the action, or a plain object in tests). */
  form: FormData | Record<string, unknown>
  /** Absolute site URL, used to build the confirmation link for the payment provider. */
  serverUrl?: string
}

/**
 * Sales tax seam. California sales tax is not collected yet: whether and how
 * (rates by address, food exemptions for sauces) is an open question for the
 * owner, see docs/phases/PHASE-2.md. Phase 3 can return a real amount here
 * (e.g. from Stripe Tax) and everything downstream already adds it in.
 */
export const calculateTax = (_args: { subtotal: number; deliveryFee: number }): number => 0

const fail = (
  code: PlaceOrderErrorCode,
  message: string,
  fieldErrors?: FieldErrors,
): PlaceOrderResult => ({ ok: false, code, message, fieldErrors })

export async function placeOrder(
  payload: Payload,
  {
    cart,
    network,
    limits,
    form,
    serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000',
  }: PlaceOrderArgs,
): Promise<PlaceOrderResult> {
  // ---- 1. Form ----
  const parsed = parseCheckout(form)
  if (!parsed.success) {
    return fail('invalid', 'Please check the highlighted fields.', parsed.fieldErrors)
  }
  const input = parsed.data

  // SECURITY: a checkout ID only brings back an order for the shopper who
  // placed it. The ID is random per checkout page, but if one ever leaked (a
  // cached or shared copy of the page, a browser extension), whoever sent it
  // with a different email would otherwise be taken to that customer's
  // private order page. A real double submit always repeats the same email.
  if (await checkoutTakenByAnotherShopper(payload, input.checkoutId, input.email)) {
    return fail(
      'already_placed',
      'An order was already placed from this checkout page. To place another one, reload the page and try again.',
    )
  }

  // Same checkout submitted again (double click, browser retry)? Return the
  // order it already created instead of making a second one.
  // (For a card order that isn't paid yet, send them on to payment again.)
  const existing = await findOrderByCheckoutId(payload, input.checkoutId)
  if (existing) {
    return {
      ok: true,
      order: existing,
      payment: await startPaymentFor(payload, existing, serverUrl),
    }
  }

  // ---- 2. Store open? ----
  const settings = await payload.findGlobal({ slug: 'checkout-settings', depth: 0 })
  if (settings.acceptingOrders === false) {
    return fail('paused', settings.pausedMessage || 'We are not taking new orders right now.')
  }

  // ---- 2b. Checkout limits (fake-order spam, stock holds) ----
  // Per email, per network and store-wide caps on new orders; see
  // src/lib/orders/limits.ts. Runs before any stock is taken. A double
  // submit of an existing order was already answered above, so it is never
  // blocked here.
  const shopperNetwork = network === undefined ? await currentNetwork() : network
  if (!limitsDisabled() || limits) {
    const blocked = await checkOrderLimits(payload, {
      email: input.email,
      network: shopperNetwork,
      limits,
    })
    if (blocked) return fail('too_many', blocked.message)
  }

  // How the customer pays: one of the ways Checkout settings offer (card
  // only when Stripe keys are set up).
  const paymentMethod = choosePaymentMethod(
    availablePaymentMethods(settings.paymentOptions, cardPaymentsAvailable()),
    input.paymentMethod,
  )
  if (!paymentMethod) {
    return fail('invalid', 'Please choose how to pay.', {
      paymentMethod: 'That way to pay is not available right now. Please choose another.',
    })
  }

  // ---- 3. Bag ----
  const priced = await loadPricedCart(payload, cart, {
    maxQuantityPerItem: settings.maxQuantityPerItem ?? 10,
  })
  if (priced.isEmpty) return fail('empty_cart', 'Your bag is empty.')
  if (priced.hasIssues) {
    return fail(
      'cart_changed',
      'Some items in your bag changed (stock or availability). Please review your bag and try again.',
    )
  }

  // ---- 4. Delivery ----
  let method: DeliveryMethod | null = null
  try {
    method = await payload.findByID({
      collection: 'delivery-methods',
      id: input.deliveryMethod,
      depth: 0,
    })
  } catch {
    method = null // findByID throws NotFound for unknown IDs
  }
  if (!method || method.active === false) {
    return fail('invalid', 'Please choose a delivery option.', {
      deliveryMethod: 'This delivery option is not available. Please choose another.',
    })
  }

  const addressNeeded = needsAddress(method.type)
  const missing = deliveryFieldErrors(input, {
    needsAddress: addressNeeded,
    needsPhone: method.type !== 'shipping',
  })
  if (Object.keys(missing).length > 0) {
    return fail('invalid', 'Please check the highlighted fields.', missing)
  }

  const eligibility = checkEligibility(
    method,
    {
      subtotal: priced.subtotal,
      destination: { state: input.state, postalCode: input.postalCode },
    },
    { requireAddress: addressNeeded },
  )
  if (!eligibility.ok) {
    return fail('invalid', eligibility.message, { deliveryMethod: eligibility.message })
  }

  // ---- 5. Totals ----
  const fee = deliveryFee(method, priced.subtotal)
  const tax = calculateTax({ subtotal: priced.subtotal, deliveryFee: fee })
  const total = priced.subtotal + fee + tax
  if (total !== input.expectedTotal) {
    return fail(
      'total_changed',
      `The total changed to ${formatPrice(total)} (you saw ${formatPrice(input.expectedTotal)}). Please check your order and place it again.`,
    )
  }

  // ---- 6 & 7. Reserve stock and create the order ----
  const req = await createLocalReq({}, payload)
  const inTransaction = await initTransaction(req)
  const reserved: PricedLine[] = []
  let order: Order

  try {
    for (const line of priced.lines) {
      const ok = await reserveStock(req, line.productId, line.quantity)
      if (!ok) {
        await releaseReserved(req, reserved, inTransaction)
        const title = line.product?.title ?? 'An item'
        return fail(
          'out_of_stock',
          `${title} just sold out or has fewer left. Please review your bag.`,
        )
      }
      reserved.push(line)
    }

    order = await createOrderWithRetry(req, {
      checkoutId: input.checkoutId,
      items: priced.lines.map((line) => ({
        product: line.productId,
        quantity: line.quantity,
        title: line.product?.title ?? `Product ${line.productId}`,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      })),
      subtotal: priced.subtotal,
      deliveryFee: fee,
      tax,
      amount: total,
      currency: 'USD',
      customerEmail: input.email,
      customerName: input.name,
      customerPhone: normalizeUSPhone(input.phone),
      customerNote: input.note ?? null,
      delivery: {
        method: method.id,
        name: method.name,
        type: method.type,
        estimate: method.estimate ?? null,
        pickupInstructions: method.type === 'pickup' ? (method.pickupInstructions ?? null) : null,
      },
      shippingAddress: addressNeeded
        ? {
            firstName: firstName(input.name),
            lastName: lastName(input.name),
            addressLine1: input.addressLine1,
            addressLine2: input.addressLine2 ?? null,
            city: input.city,
            state: input.state,
            postalCode: input.postalCode,
            country: 'US',
            phone: normalizeUSPhone(input.phone),
          }
        : undefined,
      status: 'pending',
      paymentStatus: 'unpaid',
      paymentMethod,
      stockReserved: true,
    })

    if (inTransaction) await commitTransaction(req)
    // Counts towards this network's hourly limit only once the order is saved.
    recordOrderPlaced(shopperNetwork)
  } catch (error) {
    await releaseReserved(req, reserved, inTransaction)
    // Lost a race with an identical submission of this same checkout? Then
    // that one created the order: return it (its stock is already reserved).
    const winner = await findOrderByCheckoutId(payload, input.checkoutId, input.email)
    if (winner) {
      return { ok: true, order: winner, payment: await startPaymentFor(payload, winner, serverUrl) }
    }

    payload.logger.error({ err: error, msg: 'placeOrder failed' })
    return fail(
      'error',
      'Sorry, something went wrong placing your order. You have not been charged; please try again.',
    )
  }

  // ---- 8. Payment ----
  // Outside the try above: the order exists now, so a payment hiccup must
  // never release its stock. Manual payment has nothing to do; for cards this
  // opens a Stripe Checkout page, or returns { kind: 'failed' } and the order
  // page offers "Pay now" (see src/lib/payments).
  const payment = await startPaymentFor(payload, order, serverUrl)
  return { ok: true, order, payment }
}

// -----------------------------------------------------------------------------
// Stock
// -----------------------------------------------------------------------------

/**
 * Atomically take `quantity` of a product out of stock, but only if at least
 * that many are left. Returns false (and changes nothing) otherwise.
 *
 * `options.atomic` makes Payload's SQL adapter run ONE statement:
 *   UPDATE products SET inventory = inventory - :qty
 *   WHERE id = :id AND inventory >= :qty RETURNING *
 * so two shoppers racing for the last item can't both get it.
 */
async function reserveStock(
  req: PayloadRequest,
  productId: number,
  quantity: number,
): Promise<boolean> {
  const updated = await req.payload.db.updateOne({
    collection: 'products',
    where: {
      and: [{ id: { equals: productId } }, { inventory: { greater_than_equal: quantity } }],
    },
    data: { inventory: { $inc: -quantity } },
    options: { atomic: true },
    req,
  })
  return Boolean(updated)
}

/** Undo reservations after a failure (only needed when there's no DB transaction to roll back). */
async function releaseReserved(req: PayloadRequest, lines: PricedLine[], inTransaction: boolean) {
  if (inTransaction) {
    await killTransaction(req)
    return
  }
  for (const line of lines) {
    await req.payload.db.updateOne({
      collection: 'products',
      id: line.productId,
      data: { inventory: { $inc: line.quantity } },
      req,
    })
  }
  lines.length = 0
}

// -----------------------------------------------------------------------------
// Order creation
// -----------------------------------------------------------------------------

/** Order data before the hook adds `orderNumber` and `accessToken`. */
type NewOrder = Omit<RequiredDataFromCollectionSlug<'orders'>, 'orderNumber' | 'accessToken'>

/**
 * The order a checkout already created, if any. With `email`, only an order
 * placed with that email counts (see checkoutTakenByAnotherShopper()).
 */
async function findOrderByCheckoutId(
  payload: Payload,
  checkoutId: string,
  email?: string,
): Promise<Order | null> {
  const { docs } = await payload.find({
    collection: 'orders',
    where: { checkoutId: { equals: checkoutId } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  const order = docs[0] ?? null
  if (order && email !== undefined && !sameEmail(order.customerEmail, email)) return null
  return order
}

/**
 * True when this checkout ID already made an order for a DIFFERENT email.
 * Compared case-insensitively: the form schema lower-cases input, but an
 * admin may have retyped the address on the order since.
 */
async function checkoutTakenByAnotherShopper(
  payload: Payload,
  checkoutId: string,
  email: string,
): Promise<boolean> {
  const order = await findOrderByCheckoutId(payload, checkoutId)
  return order !== null && !sameEmail(order.customerEmail, email)
}

const sameEmail = (a: string | null | undefined, b: string): boolean =>
  (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Create the order. The `beforeValidate` hook assigns the next order number;
 * if another order took that number in the same instant, the unique index
 * rejects this one and we try again with the next number.
 */
async function createOrderWithRetry(
  req: PayloadRequest,
  data: NewOrder,
  attempts = 3,
): Promise<Order> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await req.payload.create({
        collection: 'orders',
        // orderNumber and accessToken are filled in by the collection's hook.
        data: data as RequiredDataFromCollectionSlug<'orders'>,
        req,
      })
    } catch (error) {
      // Payload reports unique-index clashes as a ValidationError naming the field.
      const isDuplicateNumber =
        error instanceof Error && /orderNumber/.test(errorText(error)) && attempt < attempts
      if (!isDuplicateNumber) throw error
    }
  }
}

/** Message plus any field details Payload attached (ValidationError keeps them in `data`). */
const errorText = (error: Error): string => {
  const data = (error as { data?: unknown }).data
  return `${error.message} ${data ? JSON.stringify(data) : ''}`
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const lastName = (name: string) => name.trim().split(/\s+/).slice(1).join(' ') || null
