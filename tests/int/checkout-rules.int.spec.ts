/**
 * Checkout rules that run in both the browser and the server, tested without
 * a database:
 *   - delivery eligibility and fees (src/lib/delivery.ts)
 *   - the checkout form schema (src/lib/checkout/schema.ts)
 *   - US address helpers (src/lib/us.ts)
 */
import { randomUUID } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { deliveryFieldErrors, parseCheckout, type CheckoutInput } from '@/lib/checkout/schema'
import {
  checkEligibility,
  deliveryFee,
  needsAddress,
  parseZipPatterns,
  zipMatches,
  type DeliveryRules,
} from '@/lib/delivery'
import { formatUSPhone, isZipCode, normalizeUSPhone, stateName } from '@/lib/us'

const shipping: DeliveryRules = {
  type: 'shipping',
  fee: 800,
  freeOver: 7500,
  minimumOrder: null,
  allowedStates: ['CA'],
  allowedZipCodes: null,
  active: true,
}
const dropoff: DeliveryRules = {
  type: 'local_delivery',
  fee: 500,
  freeOver: null,
  minimumOrder: 2000,
  allowedStates: ['CA'],
  allowedZipCodes: '94110, 94112\n940*',
  active: true,
}
const pickup: DeliveryRules = {
  type: 'pickup',
  fee: 0,
  freeOver: null,
  minimumOrder: null,
  allowedStates: ['CA'],
  allowedZipCodes: null,
  active: true,
}

describe('ZIP code areas', () => {
  it('parses ZIPs and prefixes, ignoring junk', () => {
    expect(parseZipPatterns('94110, 94112\n940* ; 9411 abc 123456 9*')).toEqual([
      '94110',
      '94112',
      '940*',
      '9*',
    ])
    expect(parseZipPatterns(null)).toEqual([])
  })

  it('matches exact ZIPs, prefixes and ZIP+4', () => {
    const patterns = ['94110', '940*']
    expect(zipMatches('94110', patterns)).toBe(true)
    expect(zipMatches('94110-1234', patterns)).toBe(true)
    expect(zipMatches('94025', patterns)).toBe(true)
    expect(zipMatches('94111', patterns)).toBe(false)
    expect(zipMatches('90001', [])).toBe(true) // empty list = anywhere
  })
})

describe('checkEligibility', () => {
  it('allows an address in an allowed state', () => {
    expect(
      checkEligibility(shipping, {
        subtotal: 1000,
        destination: { state: 'CA', postalCode: '90001' },
      }),
    ).toEqual({ ok: true })
  })

  it('rejects other states, naming the allowed ones', () => {
    const result = checkEligibility(shipping, {
      subtotal: 1000,
      destination: { state: 'NV', postalCode: '89501' },
    })
    expect(result).toMatchObject({ ok: false, problem: 'state' })
    if (!result.ok) expect(result.message).toBe('Only delivers to CA.')
  })

  it('allows every state when the list is empty', () => {
    const anywhere = { ...shipping, allowedStates: [] }
    expect(checkEligibility(anywhere, { subtotal: 1000, destination: { state: 'NY' } }).ok).toBe(
      true,
    )
  })

  it('limits local drop-off to its ZIP area', () => {
    const inside = checkEligibility(dropoff, {
      subtotal: 3000,
      destination: { state: 'CA', postalCode: '94112' },
    })
    const outside = checkEligibility(dropoff, {
      subtotal: 3000,
      destination: { state: 'CA', postalCode: '90001' },
    })
    expect(inside.ok).toBe(true)
    expect(outside).toMatchObject({ ok: false, problem: 'zip' })
  })

  it('enforces the minimum order', () => {
    expect(
      checkEligibility(dropoff, {
        subtotal: 1999,
        destination: { state: 'CA', postalCode: '94110' },
      }),
    ).toMatchObject({
      ok: false,
      problem: 'minimum',
      message: 'Available for orders of $20.00 or more.',
    })
  })

  it('does not rule an option out while the address is still being typed', () => {
    expect(checkEligibility(dropoff, { subtotal: 3000, destination: {} }).ok).toBe(true)
  })

  it('requires the address at submit time when asked to', () => {
    expect(
      checkEligibility(shipping, { subtotal: 1000, destination: {} }, { requireAddress: true }),
    ).toMatchObject({ ok: false, problem: 'address' })
  })

  it('never needs an address for pickup', () => {
    expect(needsAddress('pickup')).toBe(false)
    expect(needsAddress('shipping')).toBe(true)
    expect(needsAddress('local_delivery')).toBe(true)
    expect(
      checkEligibility(
        pickup,
        { subtotal: 100, destination: { state: 'NY' } },
        { requireAddress: true },
      ),
    ).toEqual({ ok: true })
  })

  it('rejects inactive options', () => {
    expect(checkEligibility({ ...pickup, active: false }, { subtotal: 100 })).toMatchObject({
      ok: false,
      problem: 'inactive',
    })
  })
})

describe('deliveryFee', () => {
  it('charges the fee below the free-delivery threshold and nothing at or above it', () => {
    expect(deliveryFee(shipping, 7499)).toBe(800)
    expect(deliveryFee(shipping, 7500)).toBe(0)
  })

  it('charges the fee when there is no threshold', () => {
    expect(deliveryFee(dropoff, 100_000)).toBe(500)
    expect(deliveryFee({ fee: 500, freeOver: 0 }, 100_000)).toBe(500)
  })
})

describe('checkout form schema', () => {
  const valid = {
    email: '  Ada@Example.COM ',
    name: ' Ada Lovelace ',
    phone: '(415) 555-0123',
    deliveryMethod: '3',
    addressLine1: '1 Market St',
    addressLine2: '',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
    note: '',
    expectedTotal: '9600',
    checkoutId: randomUUID(),
  }

  it('accepts a complete form and normalises it', () => {
    const parsed = parseCheckout(valid)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data).toMatchObject({
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      deliveryMethod: 3,
      expectedTotal: 9600,
      addressLine2: undefined, // empty strings become "not given"
      note: undefined,
    })
  })

  it('reads FormData the same way', () => {
    const formData = new FormData()
    for (const [key, value] of Object.entries(valid)) formData.set(key, value)
    expect(parseCheckout(formData).success).toBe(true)
  })

  it('reports one message per invalid field', () => {
    const parsed = parseCheckout({
      ...valid,
      email: 'not-an-email',
      name: '',
      phone: '12',
      deliveryMethod: '',
      state: 'ZZ',
      postalCode: '9410',
      checkoutId: 'nope',
    })
    expect(parsed.success).toBe(false)
    if (parsed.success) return
    expect(Object.keys(parsed.fieldErrors).sort()).toEqual(
      ['checkoutId', 'deliveryMethod', 'email', 'name', 'phone', 'postalCode', 'state'].sort(),
    )
    expect(parsed.fieldErrors.deliveryMethod).toBe('Choose a delivery option.')
  })

  it('rejects overly long notes', () => {
    const parsed = parseCheckout({ ...valid, note: 'x'.repeat(501) })
    expect(parsed.success).toBe(false)
  })

  it('works out which delivery fields are missing for each option', () => {
    const base = {
      phone: undefined,
      addressLine1: undefined,
      city: undefined,
      state: undefined,
      postalCode: undefined,
    } as unknown as CheckoutInput
    expect(
      Object.keys(deliveryFieldErrors(base, { needsAddress: true, needsPhone: false })).sort(),
    ).toEqual(['addressLine1', 'city', 'postalCode', 'state'])
    expect(
      Object.keys(deliveryFieldErrors(base, { needsAddress: false, needsPhone: true })),
    ).toEqual(['phone'])
    expect(deliveryFieldErrors(base, { needsAddress: false, needsPhone: false })).toEqual({})
  })
})

describe('US helpers', () => {
  it('validates ZIP codes', () => {
    expect(isZipCode('94110')).toBe(true)
    expect(isZipCode('94110-1234')).toBe(true)
    expect(isZipCode('9411')).toBe(false)
    expect(isZipCode('ABCDE')).toBe(false)
  })

  it('normalises and formats US phone numbers', () => {
    expect(normalizeUSPhone('+1 (415) 555-0123')).toBe('4155550123')
    expect(normalizeUSPhone('415.555.0123')).toBe('4155550123')
    expect(normalizeUSPhone('555-0123')).toBeNull()
    expect(normalizeUSPhone('1234567890')).toBeNull() // area codes never start with 1
    expect(formatUSPhone('4155550123')).toBe('(415) 555-0123')
  })

  it('names states', () => {
    expect(stateName('CA')).toBe('California')
    expect(stateName('XX')).toBe('XX')
  })
})
