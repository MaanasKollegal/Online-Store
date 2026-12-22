/**
 * What the checkout form sends, and how it is validated.
 *
 * Validation happens twice with the same zod schema:
 *   - in the browser, for instant feedback while typing (optional nicety);
 *   - on the server, in the order service, which is the check that counts.
 *
 * The form posts flat `FormData` fields (names below), so it also works as a
 * plain HTML form without JavaScript.
 *
 * Pure module: safe to import from client components.
 */
import { z } from 'zod'

import { isZipCode, normalizeUSPhone, US_STATE_CODES } from '@/lib/us'

/** Form field names, shared by the form component and the error messages. */
export const CHECKOUT_FIELDS = [
  'email',
  'name',
  'phone',
  'deliveryMethod',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'note',
  'paymentMethod',
  'expectedTotal',
  'checkoutId',
] as const

export type CheckoutField = (typeof CHECKOUT_FIELDS)[number]

/** Field name → message, as returned to the form. */
export type FieldErrors = Partial<Record<CheckoutField, string>>

/** Empty strings from the form become `undefined`, so optional fields stay optional. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .optional()
    .transform((value) => (value ? value : undefined))

/** The fields every order needs. */
export const checkoutSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Enter your email address.')
    .max(254, 'That email address is too long.')
    .pipe(z.email('Enter a valid email address, like name@example.com.')),
  name: z
    .string()
    .trim()
    .min(1, 'Enter your name.')
    .max(100, 'Keep your name under 100 characters.'),
  phone: optionalText(30).refine(
    (value) => value === undefined || normalizeUSPhone(value) !== null,
    'Enter a 10-digit US phone number, e.g. (415) 555-0123.',
  ),
  deliveryMethod: z.coerce
    .number({ error: 'Choose a delivery option.' })
    .int('Choose a delivery option.')
    .positive('Choose a delivery option.'),
  addressLine1: optionalText(120),
  addressLine2: optionalText(120),
  city: optionalText(60),
  state: z
    .enum(US_STATE_CODES, { error: 'Choose a state.' })
    .optional()
    .or(z.literal('').transform(() => undefined)),
  postalCode: optionalText(10).refine(
    (value) => value === undefined || isZipCode(value),
    'Enter a 5-digit ZIP code, e.g. 94110.',
  ),
  note: optionalText(500),
  /**
   * "stripe" (card) or "manual" (pay after ordering), when the checkout
   * offers a choice. Left out, the server uses the only method offered.
   * Whether the chosen one is allowed is checked in placeOrder().
   */
  paymentMethod: z
    .enum(['stripe', 'manual'], { error: 'Choose how to pay.' })
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /**
   * The total (in cents) the customer saw when they pressed "Place order".
   * If prices, stock or the delivery fee changed in the meantime, the server
   * refuses the order instead of charging a different amount than shown.
   */
  expectedTotal: z.coerce.number().int().nonnegative(),
  /**
   * A random ID put in the form when the checkout page is rendered. Stored on
   * the order (unique), so pressing "Place order" twice, or the browser
   * re-sending the form, returns the same order instead of creating two.
   */
  checkoutId: z.uuid('Please reload the checkout page and try again.'),
})

export type CheckoutInput = z.infer<typeof checkoutSchema>

/**
 * Extra requirements that depend on the chosen delivery option:
 *   - shipping and local drop-off need a full street address;
 *   - local drop-off and pickup need a phone number, to arrange the handover.
 */
export const deliveryFieldErrors = (
  input: CheckoutInput,
  { needsAddress, needsPhone }: { needsAddress: boolean; needsPhone: boolean },
): FieldErrors => {
  const errors: FieldErrors = {}
  if (needsPhone && !input.phone)
    errors.phone = 'Enter a phone number so we can arrange the handover.'
  if (needsAddress) {
    if (!input.addressLine1) errors.addressLine1 = 'Enter your street address.'
    if (!input.city) errors.city = 'Enter your city.'
    if (!input.state) errors.state = 'Choose a state.'
    if (!input.postalCode) errors.postalCode = 'Enter your ZIP code.'
  }
  return errors
}

export type ParsedCheckout =
  { success: true; data: CheckoutInput } | { success: false; fieldErrors: FieldErrors }

/** Validate a submitted form (FormData or a plain object, e.g. in tests). */
export const parseCheckout = (input: FormData | Record<string, unknown>): ParsedCheckout => {
  const raw: Record<string, unknown> = {}
  for (const field of CHECKOUT_FIELDS) {
    const value = input instanceof FormData ? input.get(field) : input[field]
    // FormData gives null for missing fields; zod treats undefined as "not sent".
    raw[field] = value ?? undefined
  }
  const result = checkoutSchema.safeParse(raw)
  if (result.success) return { success: true, data: result.data }

  const fieldErrors: FieldErrors = {}
  for (const issue of result.error.issues) {
    const field = issue.path[0] as CheckoutField | undefined
    // Keep the first message per field (zod may report several).
    if (field && !fieldErrors[field]) fieldErrors[field] = issue.message
  }
  return { success: false, fieldErrors }
}
