/**
 * Which payment provider the checkout uses.
 *
 * Phase 2: always the manual provider. Phase 3 adds `stripe.ts` (Stripe
 * Checkout in test mode) and picks it here when STRIPE_SECRET_KEY is set,
 * e.g.:
 *
 *     return process.env.STRIPE_SECRET_KEY ? stripePayment : manualPayment
 *
 * Nothing else in the checkout needs to change. See ./types.ts for the flow.
 */
import { manualPayment } from './manual'
import type { PaymentProvider } from './types'

export type { PaymentProvider, PaymentStart } from './types'

export const getPaymentProvider = (): PaymentProvider => manualPayment
