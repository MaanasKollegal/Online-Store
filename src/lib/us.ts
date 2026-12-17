/**
 * United States address helpers.
 *
 * The store only delivers inside the US (mostly California), so addresses use
 * US conventions everywhere: a two-letter state code and a 5-digit ZIP code
 * (optionally ZIP+4). These lists and checks are shared by the admin (select
 * options), the checkout form (validation) and the delivery rules.
 *
 * Pure module: no database or Next.js imports, safe in client components.
 */

/** The 50 states plus Washington, D.C., as `{ label, value }` select options. */
export const US_STATES = [
  { label: 'Alabama', value: 'AL' },
  { label: 'Alaska', value: 'AK' },
  { label: 'Arizona', value: 'AZ' },
  { label: 'Arkansas', value: 'AR' },
  { label: 'California', value: 'CA' },
  { label: 'Colorado', value: 'CO' },
  { label: 'Connecticut', value: 'CT' },
  { label: 'Delaware', value: 'DE' },
  { label: 'District of Columbia', value: 'DC' },
  { label: 'Florida', value: 'FL' },
  { label: 'Georgia', value: 'GA' },
  { label: 'Hawaii', value: 'HI' },
  { label: 'Idaho', value: 'ID' },
  { label: 'Illinois', value: 'IL' },
  { label: 'Indiana', value: 'IN' },
  { label: 'Iowa', value: 'IA' },
  { label: 'Kansas', value: 'KS' },
  { label: 'Kentucky', value: 'KY' },
  { label: 'Louisiana', value: 'LA' },
  { label: 'Maine', value: 'ME' },
  { label: 'Maryland', value: 'MD' },
  { label: 'Massachusetts', value: 'MA' },
  { label: 'Michigan', value: 'MI' },
  { label: 'Minnesota', value: 'MN' },
  { label: 'Mississippi', value: 'MS' },
  { label: 'Missouri', value: 'MO' },
  { label: 'Montana', value: 'MT' },
  { label: 'Nebraska', value: 'NE' },
  { label: 'Nevada', value: 'NV' },
  { label: 'New Hampshire', value: 'NH' },
  { label: 'New Jersey', value: 'NJ' },
  { label: 'New Mexico', value: 'NM' },
  { label: 'New York', value: 'NY' },
  { label: 'North Carolina', value: 'NC' },
  { label: 'North Dakota', value: 'ND' },
  { label: 'Ohio', value: 'OH' },
  { label: 'Oklahoma', value: 'OK' },
  { label: 'Oregon', value: 'OR' },
  { label: 'Pennsylvania', value: 'PA' },
  { label: 'Rhode Island', value: 'RI' },
  { label: 'South Carolina', value: 'SC' },
  { label: 'South Dakota', value: 'SD' },
  { label: 'Tennessee', value: 'TN' },
  { label: 'Texas', value: 'TX' },
  { label: 'Utah', value: 'UT' },
  { label: 'Vermont', value: 'VT' },
  { label: 'Virginia', value: 'VA' },
  { label: 'Washington', value: 'WA' },
  { label: 'West Virginia', value: 'WV' },
  { label: 'Wisconsin', value: 'WI' },
  { label: 'Wyoming', value: 'WY' },
] as const

export type USStateCode = (typeof US_STATES)[number]['value']

/** Just the codes, e.g. for `z.enum(US_STATE_CODES)`. */
export const US_STATE_CODES = US_STATES.map((s) => s.value) as [USStateCode, ...USStateCode[]]

export const isUSStateCode = (value: unknown): value is USStateCode =>
  typeof value === 'string' && (US_STATE_CODES as readonly string[]).includes(value)

/** "CA" → "California" (falls back to the input for unknown codes). */
export const stateName = (code: string | null | undefined): string =>
  US_STATES.find((s) => s.value === code)?.label ?? code ?? ''

/** 5-digit ZIP, optionally followed by "-1234" (ZIP+4). */
export const ZIP_CODE_PATTERN = /^\d{5}(?:-\d{4})?$/

export const isZipCode = (value: unknown): value is string =>
  typeof value === 'string' && ZIP_CODE_PATTERN.test(value.trim())

/** The 5-digit part of a ZIP or ZIP+4 ("94110-1234" → "94110"). */
export const zip5 = (zip: string): string => zip.trim().slice(0, 5)

/**
 * Normalise a US phone number to digits for storage and comparison.
 * Accepts "(415) 555-0123", "415.555.0123", "+1 415 555 0123".
 * Returns null unless it is a 10-digit US number (a leading 1 is dropped).
 */
export const normalizeUSPhone = (value: string | null | undefined): string | null => {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return /^[2-9]\d{9}$/.test(national) ? national : null
}

/** "4155550123" → "(415) 555-0123" for display. Other values are returned as-is. */
export const formatUSPhone = (value: string | null | undefined): string => {
  const digits = normalizeUSPhone(value)
  if (!digits) return value ?? ''
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}
