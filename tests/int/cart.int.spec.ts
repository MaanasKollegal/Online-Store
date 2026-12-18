/**
 * The bag's pure logic: the cookie format (src/lib/cart/cart.ts) and the
 * pricing rules (src/lib/cart/pricing.ts). No database needed.
 */
import { describe, expect, it } from 'vitest'

import type { Product } from '@/payload-types'
import {
  addToCart,
  cartCount,
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  parseCart,
  removeFromCart,
  serializeCart,
  setQuantity,
  type CartLine,
} from '@/lib/cart/cart'
import { cartIssueMessage, priceCart } from '@/lib/cart/pricing'

describe('cart cookie format', () => {
  it('round-trips through serialize and parse', () => {
    const lines: CartLine[] = [
      { productId: 12, quantity: 2 },
      { productId: 15, quantity: 1 },
    ]
    expect(serializeCart(lines)).toBe('12*2.15*1')
    expect(parseCart('12*2.15*1')).toEqual(lines)
  })

  it('treats a missing or empty cookie as an empty bag', () => {
    expect(parseCart(undefined)).toEqual([])
    expect(parseCart(null)).toEqual([])
    expect(parseCart('')).toEqual([])
  })

  it('skips malformed pairs instead of failing', () => {
    expect(parseCart('12*2.abc.15*x.*3.7*.0*1.8*0.9*1')).toEqual([
      { productId: 12, quantity: 2 },
      { productId: 9, quantity: 1 },
    ])
    expect(parseCart('{"json":true}')).toEqual([])
  })

  it('merges duplicate products', () => {
    expect(parseCart('5*1.5*2')).toEqual([{ productId: 5, quantity: 3 }])
  })

  it('caps quantities and the number of different products', () => {
    expect(parseCart('5*999')).toEqual([{ productId: 5, quantity: MAX_LINE_QUANTITY }])
    expect(parseCart('5*1000')).toEqual([]) // more than 3 digits is malformed
    expect(parseCart(`5*${MAX_LINE_QUANTITY}.5*5`)).toEqual([
      { productId: 5, quantity: MAX_LINE_QUANTITY },
    ])
    const many = Array.from({ length: MAX_CART_LINES + 5 }, (_, i) => `${i + 1}*1`).join('.')
    expect(parseCart(many)).toHaveLength(MAX_CART_LINES)
  })
})

describe('cart operations', () => {
  const bag: CartLine[] = [
    { productId: 1, quantity: 1 },
    { productId: 2, quantity: 3 },
  ]

  it('adds new products at the end and merges existing ones', () => {
    expect(addToCart(bag, 3, 2)).toEqual([...bag, { productId: 3, quantity: 2 }])
    expect(addToCart(bag, 1, 2)).toEqual([
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 3 },
    ])
  })

  it('never goes above the given maximum (e.g. stock)', () => {
    expect(addToCart(bag, 2, 5, 4)).toContainEqual({ productId: 2, quantity: 4 })
    expect(addToCart([], 9, 5, 2)).toEqual([{ productId: 9, quantity: 2 }])
    expect(addToCart([], 9, 1, 0)).toEqual([])
  })

  it('ignores invalid input', () => {
    expect(addToCart(bag, 0, 1)).toBe(bag)
    expect(addToCart(bag, -4, 1)).toBe(bag)
    expect(addToCart(bag, 1.5, 1)).toBe(bag)
    expect(addToCart(bag, 4, 0)).toBe(bag)
  })

  it('does not mutate its input', () => {
    const copy = structuredClone(bag)
    addToCart(bag, 1, 1)
    setQuantity(bag, 2, 1)
    removeFromCart(bag, 1)
    expect(bag).toEqual(copy)
  })

  it('sets quantities exactly, removing the line at 0', () => {
    expect(setQuantity(bag, 2, 1)).toContainEqual({ productId: 2, quantity: 1 })
    expect(setQuantity(bag, 2, 0)).toEqual([{ productId: 1, quantity: 1 }])
    expect(setQuantity(bag, 2, 50, 5)).toContainEqual({ productId: 2, quantity: 5 })
  })

  it('removes lines and counts items', () => {
    expect(removeFromCart(bag, 1)).toEqual([{ productId: 2, quantity: 3 }])
    expect(cartCount(bag)).toBe(4)
    expect(cartCount([])).toBe(0)
  })
})

describe('priceCart', () => {
  /** Minimal published product; only the fields pricing reads matter. */
  const product = (
    id: number,
    priceInUSD: number,
    inventory: number,
    extra: Partial<Product> = {},
  ) =>
    ({
      id,
      title: `Product ${id}`,
      priceInUSDEnabled: true,
      priceInUSD,
      inventory,
      ...extra,
    }) as Product

  const options = { maxQuantityPerItem: 10 }

  it('prices lines from the products, not the cookie', () => {
    const priced = priceCart(
      [
        { productId: 1, quantity: 2 },
        { productId: 2, quantity: 1 },
      ],
      [product(1, 1200, 5), product(2, 6800, 1)],
      options,
    )
    expect(priced.subtotal).toBe(2 * 1200 + 6800)
    expect(priced.itemCount).toBe(3)
    expect(priced.hasIssues).toBe(false)
    expect(priced.isEmpty).toBe(false)
    expect(priced.lines.map((l) => [l.unitPrice, l.lineTotal, l.issue])).toEqual([
      [1200, 2400, null],
      [6800, 6800, null],
    ])
  })

  it('flags products that are no longer available', () => {
    const priced = priceCart([{ productId: 99, quantity: 1 }], [], options)
    expect(priced.lines[0]).toMatchObject({ issue: 'unavailable', quantity: 0, lineTotal: 0 })
    expect(priced.isEmpty).toBe(true)
    expect(cartIssueMessage(priced.lines[0]!)).toMatch(/no longer available/)
  })

  it('never sells a product without a price', () => {
    const free = priceCart([{ productId: 1, quantity: 1 }], [product(1, 0, 5)], options)
    expect(free.lines[0]?.issue).toBe('no_price')
    const disabled = priceCart(
      [{ productId: 2, quantity: 1 }],
      [product(2, 500, 5, { priceInUSDEnabled: false })],
      options,
    )
    expect(disabled.lines[0]?.issue).toBe('no_price')
  })

  it('flags sold-out products', () => {
    const priced = priceCart([{ productId: 1, quantity: 1 }], [product(1, 500, 0)], options)
    expect(priced.lines[0]).toMatchObject({ issue: 'sold_out', quantity: 0 })
    expect(cartIssueMessage(priced.lines[0]!)).toBe('Sold out.')
  })

  it('lowers quantities to the stock level and reports it', () => {
    const priced = priceCart([{ productId: 1, quantity: 5 }], [product(1, 500, 2)], options)
    expect(priced.lines[0]).toMatchObject({
      issue: 'reduced',
      quantity: 2,
      maxQuantity: 2,
      lineTotal: 1000,
    })
    expect(priced.hasIssues).toBe(true)
    expect(cartIssueMessage(priced.lines[0]!)).toMatch(/Only 2 available/)
  })

  it('applies the per-item limit from Checkout settings', () => {
    const priced = priceCart([{ productId: 1, quantity: 6 }], [product(1, 500, 50)], {
      maxQuantityPerItem: 4,
    })
    expect(priced.lines[0]).toMatchObject({ issue: 'reduced', quantity: 4, maxQuantity: 4 })
  })
})
