/**
 * Turning Stripe events into order changes.
 *
 * Called from two places, as Stripe recommends
 * (https://docs.stripe.com/checkout/fulfillment):
 *
 *   1. the webhook (src/app/api/stripe/webhook/route.ts): the reliable path,
 *      even if the customer closes the tab right after paying;
 *   2. the order page, when the customer comes back from Stripe with
 *      `?session_id=...` (`confirmReturnFromStripe`), so they see "Paid" at
 *      once even if the webhook is a few seconds behind.
 *
 * Every function here is safe to run more than once for the same event: it
 * looks at the order first and only changes what still needs changing.
 * Changes are credited to "Stripe" in the order's history.
 */
import type { Payload } from 'payload'
import type Stripe from 'stripe'

import type { Order } from '@/payload-types'
import { formatPrice } from '@/lib/money'

import { getStripe } from './client'

export type StripeOutcome =
  | 'paid' // order marked paid
  | 'already_paid'
  | 'not_paid' // session finished without money (e.g. bank transfer still pending)
  | 'cancelled' // unpaid order cancelled and its stock put back
  | 'refunded'
  | 'noted' // only a private note was added (e.g. a partial refund)
  | 'amount_mismatch' // Stripe charged a different amount: left for the owner
  | 'no_order'
  | 'ignored'

const asStripe = { actor: 'Stripe' }

/** Add a dated line to the order's private notes. */
const withNote = (order: Order, text: string): string => {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
  return [order.internalNotes, `[${stamp} UTC, Stripe] ${text}`].filter(Boolean).join('\n')
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null)

/** The order a Checkout Session was created for (from its metadata). */
async function orderForSession(
  payload: Payload,
  session: Stripe.Checkout.Session,
): Promise<Order | null> {
  const id = session.metadata?.orderId ?? session.client_reference_id
  if (!id || !/^\d+$/.test(id)) return null
  return payload.findByID({ collection: 'orders', id: Number(id), depth: 0 }).catch(() => null)
}

/**
 * `checkout.session.completed` / `checkout.session.async_payment_succeeded`:
 * mark the order paid, once, and only if Stripe charged exactly the order's
 * total in USD.
 */
export async function fulfillCheckoutSession(
  payload: Payload,
  session: Stripe.Checkout.Session,
): Promise<StripeOutcome> {
  const order = await orderForSession(payload, session)
  if (!order) return 'no_order'
  if (session.payment_status === 'unpaid') return 'not_paid'
  if (order.paymentStatus === 'paid') return 'already_paid'
  if (order.paymentStatus === 'refunded') return 'ignored'

  if (session.amount_total !== order.amount || session.currency !== 'usd') {
    payload.logger.error(
      `Stripe session ${session.id} charged ${session.amount_total} ${session.currency} for order #${order.orderNumber} (total ${order.amount} usd). Not marking it paid.`,
    )
    await payload.update({
      collection: 'orders',
      id: order.id,
      data: {
        internalNotes: withNote(
          order,
          `Card payment of ${formatPrice(session.amount_total ?? 0)} (${session.currency?.toUpperCase()}) doesn't match the order total ${formatPrice(order.amount ?? 0)}. Check it in Stripe before marking the order paid.`,
        ),
      },
      depth: 0,
      context: asStripe,
    })
    return 'amount_mismatch'
  }

  await payload.update({
    collection: 'orders',
    id: order.id,
    data: {
      paymentStatus: 'paid',
      paymentMethod: 'stripe',
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId: idOf(session.payment_intent),
      stripeLivemode: session.livemode,
      // Paid after the order was already cancelled (e.g. the payment page
      // expired a moment before the payment went through): keep it
      // cancelled and tell the owner, who can refund or re-open it.
      ...(order.status === 'cancelled' && {
        internalNotes: withNote(
          order,
          'Paid by card after this order was cancelled. Refund it in Stripe, or re-open the order (check stock first: cancelling put the items back).',
        ),
      }),
    },
    depth: 0,
    context: asStripe,
  })
  return 'paid'
}

/**
 * `checkout.session.expired` (the payment page timed out) and
 * `checkout.session.async_payment_failed` (a delayed payment bounced):
 * cancel the still-unpaid order, which puts its items back in stock.
 *
 * Left alone when the owner has already moved the order along, when it was
 * paid some other way, or when a newer payment page is open for it.
 */
export async function cancelUnpaidCheckout(
  payload: Payload,
  session: Stripe.Checkout.Session,
  reason: string,
): Promise<StripeOutcome> {
  const order = await orderForSession(payload, session)
  if (!order) return 'no_order'
  const stillWaiting =
    order.paymentMethod === 'stripe' &&
    order.paymentStatus === 'unpaid' &&
    order.status === 'pending' &&
    (!order.stripeCheckoutSessionId || order.stripeCheckoutSessionId === session.id)
  if (!stillWaiting) return 'ignored'

  await payload.update({
    collection: 'orders',
    id: order.id,
    data: { status: 'cancelled', internalNotes: withNote(order, reason) },
    depth: 0,
    context: asStripe,
  })
  return 'cancelled'
}

/**
 * `charge.refunded`: a refund made in the Stripe Dashboard. A full refund sets
 * the payment to Refunded; a partial one adds a private note. (The order's
 * status, and so its stock, is left to the owner.)
 */
export async function recordRefund(
  payload: Payload,
  charge: Stripe.Charge,
): Promise<StripeOutcome> {
  const paymentIntent = idOf(charge.payment_intent)
  if (!paymentIntent) return 'no_order'
  const { docs } = await payload.find({
    collection: 'orders',
    where: { stripePaymentIntentId: { equals: paymentIntent } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  const order = docs[0]
  if (!order) return 'no_order'

  if (charge.refunded) {
    if (order.paymentStatus === 'refunded') return 'ignored'
    await payload.update({
      collection: 'orders',
      id: order.id,
      data: { paymentStatus: 'refunded' },
      depth: 0,
      context: asStripe,
    })
    return 'refunded'
  }
  await payload.update({
    collection: 'orders',
    id: order.id,
    data: {
      internalNotes: withNote(
        order,
        `Partly refunded in Stripe: ${formatPrice(charge.amount_refunded)} of ${formatPrice(charge.amount)}.`,
      ),
    },
    depth: 0,
    context: asStripe,
  })
  return 'noted'
}

/**
 * The webhook events handleStripeEvent() acts on. Subscribe to exactly these:
 * `npm run stripe:listen` passes them to the Stripe CLI (a test checks the
 * package.json script matches), and docs/STRIPE.md lists them for the
 * Dashboard webhook endpoint.
 */
export const STRIPE_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'charge.refunded',
] as const satisfies readonly Stripe.Event.Type[]

/** Route one verified webhook event to the handlers above. */
export async function handleStripeEvent(
  payload: Payload,
  event: Stripe.Event,
): Promise<StripeOutcome> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return fulfillCheckoutSession(payload, event.data.object)
    case 'checkout.session.expired':
      return cancelUnpaidCheckout(
        payload,
        event.data.object,
        'Cancelled automatically: the card payment page expired before the customer paid. Items were put back in stock.',
      )
    case 'checkout.session.async_payment_failed':
      return cancelUnpaidCheckout(
        payload,
        event.data.object,
        'Cancelled automatically: the delayed payment failed. Items were put back in stock.',
      )
    case 'charge.refunded':
      return recordRefund(payload, event.data.object)
    default:
      return 'ignored'
  }
}

/** Checkout Session ids look like cs_test_a1B2... or cs_live_... */
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/

/**
 * The order page, after Stripe sends the customer back with
 * `?session_id=cs_...`: fetch that session from Stripe and mark the order
 * paid if it is. The session must belong to this order, so a session id from
 * someone else's purchase can't mark this order paid.
 */
export async function confirmReturnFromStripe(
  payload: Payload,
  order: Order,
  sessionId: string,
): Promise<StripeOutcome> {
  if (order.paymentMethod !== 'stripe' || order.paymentStatus !== 'unpaid') return 'ignored'
  if (!SESSION_ID.test(sessionId)) return 'ignored'
  const session = await getStripe().checkout.sessions.retrieve(sessionId)
  if (session.metadata?.orderId !== String(order.id)) return 'ignored'
  return fulfillCheckoutSession(payload, session)
}
