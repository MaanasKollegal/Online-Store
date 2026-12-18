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
import type { PaymentProvider } from '../types'
import { getStripe } from './client'
import { checkoutSessionParams } from './session'

export const stripePayment: PaymentProvider = {
  id: 'stripe',
  label: 'Card',

  async startPayment({ order, payload, confirmationUrl }) {
    const stripe = getStripe()

    // A session for this order that is still open (double-clicked "Place
    // order", browser back button, "Pay now" again): send the customer back
    // to it instead of opening a second one.
    if (order.stripeCheckoutSessionId) {
      const existing = await stripe.checkout.sessions
        .retrieve(order.stripeCheckoutSessionId)
        .catch(() => null)
      if (existing?.status === 'open' && existing.url)
        return { kind: 'redirect', url: existing.url }
      // Already paid: the order page confirms it (fulfill.ts) when it loads.
      if (existing?.status === 'complete') return { kind: 'none' }
    }

    const session = await stripe.checkout.sessions.create(
      checkoutSessionParams(order, { confirmationUrl }),
    )
    if (!session.url) throw new Error(`Stripe returned no URL for session ${session.id}`)

    await payload.update({
      collection: 'orders',
      id: order.id,
      data: { stripeCheckoutSessionId: session.id, stripeLivemode: session.livemode },
      depth: 0,
      context: { actor: 'Stripe' },
    })
    return { kind: 'redirect', url: session.url }
  },
}
