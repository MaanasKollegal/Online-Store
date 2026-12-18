/**
 * Card payments through Stripe Checkout (Stripe's hosted payment page).
 *
 *   checkout ── placeOrder() creates the order (unpaid, stock taken)
 *                   │
 *                   ▼
 *              stripePayment.startPayment()
 *                   creates a Checkout Session for order.amount and saves its
 *                   id on the order → the customer is redirected to Stripe
 *                   │
 *        ┌──────────┴───────────┐
 *     pays                   leaves / "Back"
 *        │                      │
 *  Stripe sends                order page offers "Pay now" (a new or the
 *  checkout.session.completed  still-open session); after 60 minutes the
 *  to /api/stripe/webhook      session expires and the webhook cancels the
 *  → order marked paid         order, putting its items back in stock
 *  (the return page confirms
 *   it too, see fulfill.ts)
 *
 * No card details ever touch this server: Stripe's page collects them.
 */
import { createHash } from 'node:crypto'

import { releasesStock } from '@/lib/orders/status'
import type { PaymentProvider, PaymentStart } from '../types'
import { getStripe } from './client'
import { fulfillCheckoutSession } from './fulfill'
import { checkoutSessionParams } from './session'
import { paymentTransaction } from './transaction'

export const stripePayment: PaymentProvider = {
  id: 'stripe',
  label: 'Card',

  async startPayment({ order, payload, confirmationUrl }) {
    const stripe = getStripe()

    // An unavailable session might already be paid. Only a confirmed expiry
    // permits replacement. The caller turns lookup failures into a safe retry.
    const resume = async (id: string): Promise<PaymentStart | null> => {
      const existing = await stripe.checkout.sessions.retrieve(id)
      if (existing.status === 'open' && existing.url) return { kind: 'redirect', url: existing.url }
      if (existing.status === 'complete') {
        await fulfillCheckoutSession(payload, existing)
        return { kind: 'none' }
      }
      if (existing.status === 'expired') return null
      throw new Error(`Cannot resume Stripe session ${id}`)
    }

    const previous = order.stripeCheckoutSessionId
    if (previous) {
      const result = await resume(previous)
      if (result) return result
    }

    // Stripe requires identical parameters for a replay. Share an expiry
    // within the minute and hash the request so the key contains no private URL.
    const now = new Date(Math.floor(Date.now() / 60_000) * 60_000)
    const params = checkoutSessionParams(order, { confirmationUrl }, now)
    const idempotencyKey = createHash('sha256')
      .update(JSON.stringify([previous, params]))
      .digest('hex')
    const session = await stripe.checkout.sessions.create(params, { idempotencyKey })
    if (!session.url) throw new Error(`Stripe returned no URL for session ${session.id}`)

    // Two requests can cross a minute boundary or race an expiry webhook.
    // Publish only the URL that won the database race, while still payable.
    const current = await paymentTransaction(payload, async (req) => {
      const fresh = await payload.findByID({ collection: 'orders', id: order.id, depth: 0, req })
      if (
        fresh.paymentMethod !== 'stripe' ||
        fresh.paymentStatus !== 'unpaid' ||
        releasesStock(fresh.status)
      )
        return null
      if (fresh.stripeCheckoutSessionId && fresh.stripeCheckoutSessionId !== previous)
        return fresh.stripeCheckoutSessionId
      await payload.update({
        collection: 'orders',
        id: order.id,
        data: { stripeCheckoutSessionId: session.id, stripeLivemode: session.livemode },
        depth: 0,
        req,
      })
      return session.id
    })
    if (!current) return { kind: 'none' }
    if (current !== session.id) return (await resume(current)) ?? { kind: 'none' }
    return { kind: 'redirect', url: session.url }
  },
}
