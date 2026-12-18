/**
 * Money formatting.
 *
 * Prices are stored as integers in the currency's smallest unit (cents for
 * USD), which is how the ecommerce plugin and Stripe both represent money:
 * 2400 means $24.00. Integers avoid floating-point rounding errors
 * (0.1 + 0.2 !== 0.3).
 */

export const STORE_CURRENCY = 'USD'

/**
 * Format an amount in cents for display, e.g. formatPrice(123450) → "$1,234.50".
 * Returns an empty string for missing values so callers can render it unconditionally.
 */
export const formatPrice = (
  cents: number | null | undefined,
  currency: string = STORE_CURRENCY,
  locale = 'en-US',
): string => {
  if (cents == null || Number.isNaN(cents)) return ''

  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency })
  // Intl knows how many decimals each currency uses (2 for USD, 0 for JPY).
  const decimals = formatter.resolvedOptions().maximumFractionDigits ?? 2
  return formatter.format(cents / 10 ** decimals)
}
