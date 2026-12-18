import type { PaymentProvider } from './types'

/**
 * Phase 2 payment: no money changes hands online.
 *
 * The order is created as "unpaid"; the confirmation page shows the payment
 * instructions from Checkout settings (Venmo, Zelle, cash on drop-off...), and
 * the owner sets Payment status to "Paid" in the admin once paid.
 */
export const manualPayment: PaymentProvider = {
  id: 'manual',
  label: 'Pay after ordering',
  startPayment: async () => ({ kind: 'none' }),
}
