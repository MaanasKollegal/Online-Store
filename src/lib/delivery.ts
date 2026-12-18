/**
 * Delivery rules: which delivery options a customer may choose, and what they cost.
 *
 * The same functions run in three places, so the rules can never disagree:
 *
 *   1. the checkout form (client), to grey out options that don't apply to the
 *      address being typed and to show the fee live;
 *   2. the order service (server), which re-checks everything on submit
 *      (anything from the browser is untrusted);
 *   3. the tests (tests/int/delivery.int.spec.ts).
 *
 * Pure module: no database or Next.js imports. Money is in cents.
 */
import type { DeliveryMethod } from '@/payload-types'

import { formatPrice } from './money'
import { zip5 } from './us'

export type DeliveryType = 'shipping' | 'local_delivery' | 'pickup'

/** Types of delivery option, in the order the admin lists them. */
export const DELIVERY_TYPES = [
  { value: 'shipping', label: 'Shipping', needsAddress: true },
  { value: 'local_delivery', label: 'Local drop-off', needsAddress: true },
  { value: 'pickup', label: 'Pickup', needsAddress: false },
] as const satisfies readonly { value: DeliveryType; label: string; needsAddress: boolean }[]

/** Shipping and local drop-off need a street address; pickup doesn't. */
export const needsAddress = (type: DeliveryType | null | undefined): boolean =>
  DELIVERY_TYPES.find((t) => t.value === type)?.needsAddress ?? true

export const deliveryTypeLabel = (type: DeliveryType | null | undefined): string =>
  DELIVERY_TYPES.find((t) => t.value === type)?.label ?? ''

/**
 * The fields of a delivery option that the rules read. Accepting a `Pick`
 * (instead of the whole document) keeps the functions easy to test and lets
 * the client receive only these fields.
 */
export type DeliveryRules = Pick<
  DeliveryMethod,
  'type' | 'fee' | 'freeOver' | 'minimumOrder' | 'allowedStates' | 'allowedZipCodes' | 'active'
>

/** Where the order is going. Both parts are optional while the form is being filled in. */
export type Destination = {
  state?: string | null
  postalCode?: string | null
}

export type EligibilityProblem = 'inactive' | 'minimum' | 'state' | 'zip' | 'address'

export type Eligibility = { ok: true } | { ok: false; problem: EligibilityProblem; message: string }

// -----------------------------------------------------------------------------
// ZIP code lists
// -----------------------------------------------------------------------------

/**
 * Parse the admin's "Delivery area" text into patterns.
 * "94110, 94112\n940*" → ["94110", "94112", "940*"]. Anything that isn't a
 * 5-digit ZIP or a 1–4 digit prefix ending in * is ignored (the admin field
 * rejects such entries on save, so this only matters for old data).
 */
export const parseZipPatterns = (text: string | null | undefined): string[] =>
  (text ?? '')
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => /^\d{5}$/.test(entry) || /^\d{1,4}\*$/.test(entry))

/** Does `zip` (ZIP or ZIP+4) match any pattern? An empty pattern list matches everything. */
export const zipMatches = (zip: string, patterns: string[]): boolean => {
  if (patterns.length === 0) return true
  const five = zip5(zip)
  return patterns.some((pattern) =>
    pattern.endsWith('*') ? five.startsWith(pattern.slice(0, -1)) : five === pattern,
  )
}

// -----------------------------------------------------------------------------
// Eligibility and fees
// -----------------------------------------------------------------------------

/**
 * May an order with this `subtotal` going to `destination` use `method`?
 *
 * Address checks only run for options that need an address, and only once the
 * relevant part of the address is known: while the customer is still typing,
 * an option is not ruled out for a missing ZIP. Pass `{ requireAddress: true }`
 * at submit time to turn "missing" into a failure.
 */
export const checkEligibility = (
  method: DeliveryRules,
  { subtotal, destination = {} }: { subtotal: number; destination?: Destination },
  { requireAddress = false }: { requireAddress?: boolean } = {},
): Eligibility => {
  if (method.active === false) {
    return { ok: false, problem: 'inactive', message: 'This delivery option is no longer offered.' }
  }

  if (method.minimumOrder != null && subtotal < method.minimumOrder) {
    return {
      ok: false,
      problem: 'minimum',
      message: `Available for orders of ${formatPrice(method.minimumOrder)} or more.`,
    }
  }

  if (!needsAddress(method.type)) return { ok: true }

  const state = destination.state?.trim().toUpperCase() || null
  const postalCode = destination.postalCode?.trim() || null

  if (requireAddress && (!state || !postalCode)) {
    return { ok: false, problem: 'address', message: 'Enter a delivery address.' }
  }

  const states = method.allowedStates ?? []
  if (state && states.length > 0 && !states.includes(state as (typeof states)[number])) {
    return {
      ok: false,
      problem: 'state',
      message: `Only delivers to ${listStates(states)}.`,
    }
  }

  if (method.type === 'local_delivery' && postalCode) {
    const patterns = parseZipPatterns(method.allowedZipCodes)
    if (!zipMatches(postalCode, patterns)) {
      return {
        ok: false,
        problem: 'zip',
        message: 'Your ZIP code is outside our local drop-off area.',
      }
    }
  }

  return { ok: true }
}

/** The fee for `method` on an order with this items `subtotal` (free over the threshold). */
export const deliveryFee = (
  method: Pick<DeliveryMethod, 'fee' | 'freeOver'>,
  subtotal: number,
): number => {
  if (method.freeOver != null && method.freeOver > 0 && subtotal >= method.freeOver) return 0
  return Math.max(0, method.fee ?? 0)
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/** ["CA"] → "CA"; ["CA","NV"] → "CA and NV"; ["CA","NV","OR"] → "CA, NV and OR". */
const listStates = (states: readonly string[]) =>
  states.length <= 1
    ? (states[0] ?? '')
    : `${states.slice(0, -1).join(', ')} and ${states[states.length - 1]}`
