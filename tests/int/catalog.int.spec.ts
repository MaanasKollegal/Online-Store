/**
 * Unit tests for the pure helpers in src/lib (no database needed).
 */
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SORT,
  isOnSale,
  parsePage,
  parseSort,
  sellingPrice,
  stockStatus,
} from '@/lib/catalog'
import { mediaUrl } from '@/lib/media'
import { formatPrice } from '@/lib/money'
import { whatsappLink } from '@/lib/whatsapp'
import type { Media } from '@/payload-types'

describe('formatPrice', () => {
  it('turns cents into dollars', () => {
    expect(formatPrice(6800)).toBe('$68.00')
    expect(formatPrice(999)).toBe('$9.99')
    expect(formatPrice(0)).toBe('$0.00')
  })

  it('adds thousands separators', () => {
    expect(formatPrice(123456)).toBe('$1,234.56')
  })
})

describe('parseSort', () => {
  it('accepts known sort keys', () => {
    expect(parseSort('price-asc')).toBe('price-asc')
    expect(parseSort('name')).toBe('name')
  })

  it('falls back to the default for anything else', () => {
    expect(parseSort(undefined)).toBe(DEFAULT_SORT)
    expect(parseSort('password')).toBe(DEFAULT_SORT)
    expect(parseSort(['price-asc'])).toBe(DEFAULT_SORT)
    // Inherited object properties must not count as valid keys.
    expect(parseSort('toString')).toBe(DEFAULT_SORT)
    expect(parseSort('__proto__')).toBe(DEFAULT_SORT)
  })
})

describe('parsePage', () => {
  it('accepts positive whole numbers', () => {
    expect(parsePage('3')).toBe(3)
  })

  it.each([
    undefined,
    '',
    '0',
    '-2',
    '1.5',
    'abc',
    'Infinity',
    '1e22',
    String(Number.MAX_SAFE_INTEGER),
  ])('turns %j into page 1', (value) => {
    expect(parsePage(value)).toBe(1)
  })

  it('ignores repeated page parameters', () => {
    expect(parsePage(['3', '4'])).toBe(1)
  })
})

describe('stockStatus', () => {
  it.each([
    [10, 'in'],
    [4, 'in'],
    [3, 'low'],
    [1, 'low'],
    [0, 'out'],
    [-1, 'out'],
    [null, 'out'],
  ] as const)('inventory %j is %s', (inventory, expected) => {
    expect(stockStatus({ inventory })).toBe(expected)
  })
})

describe('sellingPrice', () => {
  it.each([
    [true, 1250, 1250],
    [true, 0, null],
    [true, -1, null],
    [true, 0.5, null],
    [true, Infinity, null],
    [true, null, null],
    [false, 1250, null],
    [null, 1250, null],
  ] as const)('enabled %j with %j cents gives %j', (priceInUSDEnabled, priceInUSD, expected) => {
    const product = { priceInUSDEnabled, priceInUSD, compareAtPriceInUSD: 1500 }
    expect(sellingPrice(product)).toBe(expected)
    expect(isOnSale(product)).toBe(expected !== null)
  })
})

describe('isOnSale', () => {
  it('is true only when the original price is higher', () => {
    const product = { priceInUSDEnabled: true, priceInUSD: 2800 }
    expect(isOnSale({ ...product, compareAtPriceInUSD: 3600 })).toBe(true)
    expect(isOnSale({ ...product, compareAtPriceInUSD: 2800 })).toBe(false)
    expect(isOnSale({ ...product, compareAtPriceInUSD: null })).toBe(false)
  })
})

describe('whatsappLink', () => {
  it('returns null without a number', () => {
    expect(whatsappLink(null)).toBeNull()
    expect(whatsappLink('')).toBeNull()
  })

  it('builds a wa.me link with an encoded message', () => {
    expect(whatsappLink('14155550123')).toBe('https://wa.me/14155550123')
    expect(whatsappLink('14155550123', 'Hi & hello?')).toBe(
      'https://wa.me/14155550123?text=Hi%20%26%20hello%3F',
    )
  })
})

describe('mediaUrl', () => {
  const media = {
    url: '/api/media/file/photo.png',
    sizes: { card: { url: '/api/media/file/photo-640x800.webp' }, large: { url: null } },
  } as unknown as Media

  it('prefers the requested size', () => {
    expect(mediaUrl(media, 'card')).toBe('/api/media/file/photo-640x800.webp')
  })

  it('falls back to the original when a size is missing', () => {
    expect(mediaUrl(media, 'large')).toBe('/api/media/file/photo.png')
    expect(mediaUrl(media)).toBe('/api/media/file/photo.png')
  })
})
