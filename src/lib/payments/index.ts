/**
 * The checkout's entry point to payments. See ./types.ts for the flow.
 *
 * - `manual` (Phase 2): pay after ordering; the owner marks orders paid.
 * - `stripe` (Phase 3): Stripe Checkout, when Stripe keys are in .env and
 *   Checkout settings → "How customers can pay" allows cards
 *   (see ./options.ts and ./stripe/).
 *
 * Each order remembers its method (`order.paymentMethod`), so "Pay now" on
 * the order page uses the same provider the checkout chose.
 */
import type { Payload } from 'payload'

import type { Order } from '@/payload-types'
import { releasesStock, type PaymentMethodValue } from '@/lib/orders/status'

import { manualPayment } from './manual'
import { stripePayment } from './stripe'
import type { PaymentProvider, PaymentStart } from './types'

export type { PaymentProvider, PaymentStart } from './types'

export const getPaymentProvider = (
  method: PaymentMethodValue | null | undefined,
): PaymentProvider => (method === 'stripe' ? stripePayment : manualPayment)

/**
 * Start (or resume) payment for an order: right after checkout, or from the
 * order page's "Pay now" button. Never throws: if the provider fails, the
 * order is kept and the customer can try again.
 */
export async function startPaymentFor(
  payload: Payload,
  order: Order,
  serverUrl: string = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000',
): Promise<PaymentStart> {
  if (order.paymentStatus !== 'unpaid' || releasesStock(order.status)) return { kind: 'none' }
  try {
    return await getPaymentProvider(order.paymentMethod).startPayment({
      order,
      payload,
      confirmationUrl: new URL(`/orders/${order.accessToken}`, serverUrl).toString(),
    })
  } catch (error) {
    payload.logger.error({
      err: error,
      msg: `Could not start payment for order #${order.orderNumber}`,
    })
    return {
      kind: 'failed',
      message:
        'We couldn\'t open the card payment page. Your order is saved: use "Pay now" below to try again.',
    }
  }
}
