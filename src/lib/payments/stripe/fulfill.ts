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
import type { Payload, PayloadRequest } from 'payload'
import type Stripe from 'stripe'

import type { Order } from '@/payload-types'
import { notifyOrderPaid } from '@/lib/email/notifications'
import { formatPrice } from '@/lib/money'

import { getStripe } from './client'
import { stripeStatus } from './config'
import { paymentTransaction } from './transaction'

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

/** Add a dated line to the order's private notes. */
const withNote = (order: Order, text: string): string => {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
  return [order.internalNotes, `[${stamp} UTC, Stripe] ${text}`].filter(Boolean).join('\n')
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null)

/** Metadata locates a candidate. Only the saved session can change the order. */
async function withSessionOrder(
  payload: Payload,
  session: Stripe.Checkout.Session,
  apply: (order: Order, req: PayloadRequest) => Promise<StripeOutcome>,
): Promise<StripeOutcome> {
  const id = session.metadata?.orderId ?? session.client_reference_id
  if (!id || !/^\d+$/.test(id)) return 'no_order'
  return paymentTransaction<StripeOutcome>(payload, async (req) => {
    // A missing order is harmless. A database error must reach the route
    // so Stripe receives a 500 and can retry the event.
    const order = await payload.findByID({
      collection: 'orders',
      id: Number(id),
      depth: 0,
      disableErrors: true,
      req,
    })
    if (!order) return 'no_order'
    if (
      order.paymentMethod !== 'stripe' ||
      order.stripeCheckoutSessionId !== session.id ||
      order.stripeLivemode !== session.livemode
    )
      return 'ignored'
    return apply(order, req)
  })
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
  const outcome = await recordSessionPayment(payload, session, 'paid')
  // Notify only after the transaction has committed, once per new payment.
  if (outcome === 'paid') {
    await notifyOrderPaid(payload, Number(session.metadata?.orderId ?? session.client_reference_id))
  }
  return outcome
}

/** An early full refund must never publish a transient paid order or queue its emails. */
async function recordSessionPayment(
  payload: Payload,
  session: Stripe.Checkout.Session,
  finalStatus: 'paid' | 'refunded',
): Promise<StripeOutcome> {
  if (session.payment_status !== 'paid') return 'not_paid'
  return withSessionOrder(payload, session, async (order, req) => {
    if (order.paymentStatus === 'paid') return 'already_paid'
    if (order.paymentStatus === 'refunded') return 'ignored'

    if (session.amount_total !== order.amount || session.currency !== 'usd') {
      payload.logger.error(
        `Stripe session ${session.id} charged ${session.amount_total} ${session.currency} for order #${order.orderNumber} (total ${order.amount} usd). Not marking it paid.`,
      )
      const note = `Card payment of ${formatPrice(session.amount_total ?? 0)} (${session.currency?.toUpperCase()}) doesn't match the order total ${formatPrice(order.amount ?? 0)}. Check it in Stripe before marking the order paid.`
      if (order.internalNotes?.includes(note)) return 'amount_mismatch'
      await payload.update({
        collection: 'orders',
        id: order.id,
        data: { internalNotes: withNote(order, note) },
        depth: 0,
        req,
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
        ...(order.status === 'cancelled' &&
          finalStatus === 'paid' && {
            internalNotes: withNote(
              order,
              'Paid by card after this order was cancelled. Refund it in Stripe, or re-open the order (check stock first: cancelling put the items back).',
            ),
          }),
      },
      depth: 0,
      req,
    })
    if (finalStatus === 'refunded') {
      // Preserve the payment timestamp and both history entries in one commit.
      await payload.update({
        collection: 'orders',
        id: order.id,
        data: { paymentStatus: 'refunded' },
        depth: 0,
        req,
      })
    }
    return finalStatus
  })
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
  return withSessionOrder(payload, session, async (order, req) => {
    const stillWaiting = order.paymentStatus === 'unpaid' && order.status === 'pending'
    if (!stillWaiting) return 'ignored'

    await payload.update({
      collection: 'orders',
      id: order.id,
      data: { status: 'cancelled', internalNotes: withNote(order, reason) },
      depth: 0,
      req,
    })
    return 'cancelled'
  })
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
  // Stripe can deliver the refund before checkout.session.completed. The
  // PaymentIntent metadata is copied to the Charge. Verify its identity
  // against our saved session before using that hint to reconcile payment.
  let orderId = docs[0]?.id
  if (!orderId) {
    const hint = charge.metadata?.orderId
    if (!hint || !/^\d+$/.test(hint)) return 'no_order'
    const candidate = await payload.findByID({
      collection: 'orders',
      id: Number(hint),
      depth: 0,
      disableErrors: true,
    })
    if (candidate?.paymentMethod !== 'stripe' || !candidate.stripeCheckoutSessionId)
      return 'no_order'
    const session = await getStripe().checkout.sessions.retrieve(candidate.stripeCheckoutSessionId)
    if (idOf(session.payment_intent) !== paymentIntent || session.metadata?.orderId !== hint)
      return 'ignored'
    if (charge.refunded) {
      const outcome = await recordSessionPayment(payload, session, 'refunded')
      // A concurrent completion may have recorded the payment while we looked
      // up the session. Verify its saved intent and refund it as usual below.
      if (outcome !== 'already_paid') return outcome
    } else {
      await fulfillCheckoutSession(payload, session)
    }
    orderId = candidate.id
  }

  return paymentTransaction<StripeOutcome>(payload, async (req) => {
    const order = await payload.findByID({ collection: 'orders', id: orderId, depth: 0, req })
    if (order.stripePaymentIntentId !== paymentIntent || order.paymentStatus === 'refunded')
      return 'ignored'
    if (charge.refunded) {
      await payload.update({
        collection: 'orders',
        id: order.id,
        data: { paymentStatus: 'refunded' },
        depth: 0,
        req,
      })
      return 'refunded'
    }
    // amount_refunded is cumulative for this charge, including on redelivery.
    const note = `Partly refunded in Stripe: ${formatPrice(charge.amount_refunded)} of ${formatPrice(charge.amount)}. (${charge.id})`
    if (order.internalNotes?.includes(note)) return 'ignored'
    await payload.update({
      collection: 'orders',
      id: order.id,
      data: { internalNotes: withNote(order, note) },
      depth: 0,
      req,
    })
    return 'noted'
  })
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
  const status = stripeStatus()
  if (!status.ready || event.livemode !== (status.mode === 'live')) return 'ignored'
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
  if (sessionId !== order.stripeCheckoutSessionId || !SESSION_ID.test(sessionId)) return 'ignored'
  const session = await getStripe().checkout.sessions.retrieve(sessionId)
  if (session.metadata?.orderId !== String(order.id)) return 'ignored'
  return fulfillCheckoutSession(payload, session)
}
