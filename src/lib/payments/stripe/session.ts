/**
 * What we ask Stripe Checkout to charge for an order (pure: no SDK calls,
 * so it is unit-tested in tests/int/stripe.int.spec.ts).
 *
 * The charge is built from the ORDER, not from the bag: the item names and
 * unit prices saved on the order at checkout, plus its delivery fee and tax.
 * Their sum must equal `order.amount` (the total the customer agreed to);
 * if it doesn't, we refuse to create a payment rather than charge a
 * different amount.
 *
 * (The ecommerce plugin's own Stripe adapter charges the cart subtotal only,
 * without our delivery fee, which is why the store has its own provider.)
 */
import type Stripe from 'stripe'

import type { Order } from '@/payload-types'

/**
 * How long the Stripe payment page stays open. Stripe allows 30 minutes to
 * 24 hours. When it expires unpaid, the webhook cancels the order and puts its
 * items back in stock (see fulfill.ts), so a shopper who walks away doesn't
 * hold stock for a day.
 */
export const CHECKOUT_SESSION_MINUTES = 60

export type SessionUrls = {
  /** The customer's order page, e.g. https://shop.example/orders/<token>. */
  confirmationUrl: string
}

type LineItem = Stripe.Checkout.SessionCreateParams.LineItem

const usdLine = (name: string, unitAmount: number, quantity = 1): LineItem => ({
  quantity,
  price_data: {
    currency: 'usd',
    unit_amount: unitAmount,
    product_data: { name: name.slice(0, 250) },
  },
})

/** Stripe line items for an order: one per product, plus delivery and tax. */
export function orderLineItems(order: Order): LineItem[] {
  const lines: LineItem[] = (order.items ?? []).map((item) =>
    usdLine(item.title ?? 'Item', item.unitPrice ?? 0, item.quantity),
  )
  if (order.deliveryFee && order.deliveryFee > 0) {
    lines.push(usdLine(`Delivery: ${order.delivery?.name ?? 'delivery'}`, order.deliveryFee))
  }
  if (order.tax && order.tax > 0) lines.push(usdLine('Sales tax', order.tax))
  return lines
}

/** Total in cents of a list of line items. */
export const lineItemsTotal = (lines: LineItem[]): number =>
  lines.reduce((sum, line) => sum + (line.price_data?.unit_amount ?? 0) * (line.quantity ?? 1), 0)

/** Thrown when an order's lines don't add up to its total. */
export class AmountMismatchError extends Error {
  constructor(order: Order, linesTotal: number) {
    super(
      `Order #${order.orderNumber}: line items total ${linesTotal} cents but the order total is ${order.amount} cents.`,
    )
    this.name = 'AmountMismatchError'
  }
}

/**
 * Parameters for `stripe.checkout.sessions.create()`.
 *
 * - `client_reference_id` + `metadata.orderId`: how the webhook finds the order.
 * - `success_url` returns to the order page with the session id, so the page
 *   can confirm the payment at once (the webhook does it too, in case the
 *   customer never comes back).
 * - `cancel_url` ("Back" on Stripe's page) returns to the order page, which
 *   offers "Pay now" again.
 * - No address collection: we already have the delivery address.
 */
export function checkoutSessionParams(
  order: Order,
  { confirmationUrl }: SessionUrls,
  now: Date = new Date(),
): Stripe.Checkout.SessionCreateParams {
  const lineItems = orderLineItems(order)
  const total = lineItemsTotal(lineItems)
  if (total !== order.amount || total <= 0) throw new AmountMismatchError(order, total)

  const metadata = { orderId: String(order.id), orderNumber: String(order.orderNumber) }
  const join = (query: string) =>
    `${confirmationUrl}${confirmationUrl.includes('?') ? '&' : '?'}${query}`

  return {
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    line_items: lineItems,
    customer_email: order.customerEmail,
    client_reference_id: String(order.id),
    metadata,
    payment_intent_data: {
      metadata,
      description: `Order #${order.orderNumber}`,
    },
    // Stripe replaces {CHECKOUT_SESSION_ID} with the real id on the way back.
    success_url: join('session_id={CHECKOUT_SESSION_ID}'),
    cancel_url: join('payment=cancelled'),
    expires_at: Math.floor(now.getTime() / 1000) + CHECKOUT_SESSION_MINUTES * 60,
  }
}
