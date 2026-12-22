/**
 * The payment "seam": the one interface the checkout talks to, so that
 * switching on card payments in Phase 3 means adding a provider here rather
 * than rewriting the checkout.
 *
 * Flow (both phases):
 *
 *   placeOrder()  validates the bag, reserves stock and creates the order
 *                 with paymentStatus "unpaid"
 *        │
 *        ▼
 *   provider.startPayment(order)
 *        ├─ manual (Phase 2): nothing to do online → { kind: 'none' }
 *        │     The customer sees the confirmation page with the owner's
 *        │     payment instructions; the owner marks the order paid in the
 *        │     admin when the money arrives.
 *        └─ stripe (Phase 3): create a Stripe Checkout Session for
 *              order.amount → { kind: 'redirect', url }. A Stripe webhook
 *              then marks the order paid (see ./stripe/fulfill.ts).
 *
 * If starting the payment fails (Stripe unreachable), the order still
 * exists, unpaid: → { kind: 'failed' } and the order page offers "Pay now".
 */
import type { Payload } from 'payload'

import type { Order } from '@/payload-types'
import type { PaymentMethodValue } from '@/lib/orders/status'

export type PaymentStart =
  /** No online step: go straight to the order confirmation page. */
  | { kind: 'none' }
  /** Send the customer to a hosted payment page (e.g. Stripe Checkout). */
  | { kind: 'redirect'; url: string }
  /** The payment page couldn't be opened; the order is saved and can be paid later. */
  | { kind: 'failed'; message: string }

export interface PaymentProvider {
  /** Stored on the order as `paymentMethod`. */
  id: PaymentMethodValue
  /** Shown at checkout, e.g. "Pay after ordering" or "Card". */
  label: string
  /**
   * Called once, right after the order is created.
   * `confirmationUrl` is the customer's order page (/orders/<token>), where a
   * hosted payment page should send them back to.
   */
  startPayment(args: {
    order: Order
    payload: Payload
    confirmationUrl: string
  }): Promise<PaymentStart>
}
