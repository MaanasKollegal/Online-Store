/**
 * Which ways to pay the checkout offers (pure, unit-tested).
 *
 * The owner picks "How customers can pay" in Checkout settings; whether card
 * payments actually work depends on Stripe keys being in .env
 * (stripe/config.ts). If the owner chose card payments but the keys are
 * missing, the shop falls back to "Pay after ordering" rather than closing.
 */
import type { PaymentMethodValue } from '@/lib/orders/status'

export const PAYMENT_OPTION_SETTINGS = [
  { value: 'pay_later', label: 'Pay after ordering only (Venmo, Zelle, cash…)' },
  { value: 'card', label: 'Card only (Stripe)' },
  { value: 'card_or_pay_later', label: 'Card or pay after ordering: customer chooses' },
] as const

export type PaymentOptionsSetting = (typeof PAYMENT_OPTION_SETTINGS)[number]['value']

/** Payment methods to show at checkout, in display order (the first is preselected). */
export function availablePaymentMethods(
  setting: PaymentOptionsSetting | null | undefined,
  cardAvailable: boolean,
): PaymentMethodValue[] {
  if (!cardAvailable || !setting || setting === 'pay_later') return ['manual']
  return setting === 'card' ? ['stripe'] : ['stripe', 'manual']
}

/**
 * The method for a submitted checkout: the one the customer picked if it's
 * offered, the only one if there's no choice, or null when they picked one
 * that isn't offered (e.g. card payments were switched off meanwhile).
 */
export function choosePaymentMethod(
  available: PaymentMethodValue[],
  requested: PaymentMethodValue | null | undefined,
): PaymentMethodValue | null {
  if (requested) return available.includes(requested) ? requested : null
  return available[0] ?? null
}
