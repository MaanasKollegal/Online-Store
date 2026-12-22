/**
 * Stripe settings from the environment (`.env`), and whether card payments
 * can be offered at all.
 *
 *   STRIPE_SECRET_KEY               sk_test_... from the Stripe Dashboard
 *                                   (Developers → API keys, "Test mode" on)
 *   STRIPE_WEBHOOKS_SIGNING_SECRET  whsec_... from `stripe listen` or the
 *                                   webhook endpoint in the Dashboard
 *   STRIPE_LIVE_MODE=true           only when going live (Phase 5): without
 *                                   it, live keys (sk_live_...) are refused
 *
 * Kept free of the Stripe SDK so the checkout page and admin can ask "is
 * Stripe set up?" cheaply. See docs/STRIPE.md for the setup steps.
 */

export type StripeMode = 'test' | 'live'

/**
 * Environment variables, as a plain map so tests can pass `{}` instead of the
 * whole of process.env. Only the three STRIPE_* names above are read.
 */
export type StripeEnv = Record<string, string | undefined>

export type StripeStatus =
  | { ready: true; mode: StripeMode; webhookSecret: boolean }
  | { ready: false; reason: 'missing_key' | 'live_key_refused' | 'invalid_key' }

/** Secret keys start with sk_ (standard) or rk_ (restricted), then test_ or live_. */
const KEY_PATTERN = /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/

export function stripeStatus(env: StripeEnv = process.env): StripeStatus {
  const key = env.STRIPE_SECRET_KEY?.trim()
  if (!key) return { ready: false, reason: 'missing_key' }

  const match = KEY_PATTERN.exec(key)
  if (!match) return { ready: false, reason: 'invalid_key' }

  const mode: StripeMode = match[2] === 'live' ? 'live' : 'test'
  // Phase 3 is test mode only. Taking real money needs a deliberate switch,
  // so a live key pasted into .env by mistake can't charge anyone.
  if (mode === 'live' && env.STRIPE_LIVE_MODE !== 'true') {
    return { ready: false, reason: 'live_key_refused' }
  }
  return { ready: true, mode, webhookSecret: Boolean(env.STRIPE_WEBHOOKS_SIGNING_SECRET?.trim()) }
}

/** True when the checkout may offer card payments. */
export const cardPaymentsAvailable = (env: StripeEnv = process.env): boolean =>
  stripeStatus(env).ready

/** Human-readable explanation for the admin (Checkout settings). */
export function describeStripeStatus(status: StripeStatus): string {
  if (status.ready) {
    const mode = status.mode === 'test' ? 'test mode (no real money)' : 'LIVE mode (real payments)'
    return status.webhookSecret
      ? `Connected in ${mode}.`
      : `Connected in ${mode}, but STRIPE_WEBHOOKS_SIGNING_SECRET is missing: a payment is only confirmed when the customer comes back to the order page, and unpaid card orders are not cancelled automatically.`
  }
  switch (status.reason) {
    case 'missing_key':
      return 'Not set up: add STRIPE_SECRET_KEY to .env (see docs/STRIPE.md). Card payments are hidden until then.'
    case 'invalid_key':
      return "STRIPE_SECRET_KEY doesn't look like a Stripe secret key (sk_test_...). Card payments are hidden."
    case 'live_key_refused':
      return 'STRIPE_SECRET_KEY is a live key, but STRIPE_LIVE_MODE=true is not set. Card payments are hidden so no real card is charged by mistake.'
  }
}
