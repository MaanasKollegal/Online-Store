import Stripe from 'stripe'

import { stripeStatus } from './config'

/**
 * The Stripe SDK client, created on first use.
 *
 * Created lazily (not at import time) so that building the site or running
 * it without Stripe keys works: nothing touches Stripe until a customer pays
 * by card. The SDK pins the Stripe API version it was built for (see
 * node_modules/stripe/esm/apiVersion.js), so upgrading the `stripe` package
 * is how the API version changes; read Stripe's changelog when doing so.
 */
let client: Stripe | null = null

export function getStripe(): Stripe {
  if (client) return client
  const status = stripeStatus()
  if (!status.ready) {
    throw new Error(`Stripe is not available (${status.reason}). See docs/STRIPE.md.`)
  }
  client = new Stripe(process.env.STRIPE_SECRET_KEY!.trim(), {
    // A shopper is waiting on "Opening secure payment…" during these calls,
    // so give up after 15 s (the SDK's default is 80 s) and retry once.
    // Retries reuse the same idempotency key, so a retried "create session"
    // can't create two. Worst case is about 30 s before the order page says
    // "couldn't open the payment page" and offers "Pay now".
    timeout: 15_000,
    maxNetworkRetries: 1,
    appInfo: { name: 'online-store' },
  })
  return client
}

/**
 * Tests replace the client with one whose HTTP calls go to a fake Stripe
 * (see tests/helpers/fakeStripe.ts). Pass null to go back to the real one.
 */
export function setStripeForTests(fake: Stripe | null): void {
  client = fake
}
