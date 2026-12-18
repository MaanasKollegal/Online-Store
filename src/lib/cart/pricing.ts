/**
 * Turn cart lines (product ID + quantity) into a priced bag, using the
 * database as the only source of truth for names, prices and stock.
 *
 * Used by the bag page, the checkout page and the order service, so all three
 * always agree on what is in the bag and what it costs.
 *
 * Split in two so the rules are testable without a database:
 *   - this file (pure): `priceCart(lines, products, options)` applies the
 *     rules; safe to import from client components (for the types and
 *     `cartIssueMessage`)
 *   - ./load.ts (server): fetches the products and calls `priceCart`
 */
import { sellingPrice } from '@/lib/catalog'
import type { Product } from '@/payload-types'

import type { CartLine } from './cart'

/** Why a line can't be bought exactly as it is in the bag. */
export type CartIssue =
  | 'unavailable' // deleted, unpublished, or its collection was hidden
  | 'no_price' // published without a price (shouldn't happen, but never sell for $0)
  | 'sold_out' // inventory is 0
  | 'reduced' // fewer in stock (or allowed per order) than requested

export type PricedLine = {
  productId: number
  /** null when the product is no longer available to shoppers. */
  product: Product | null
  /** What the bag asked for. */
  requestedQuantity: number
  /** What can actually be bought: min(requested, stock, per-item limit); 0 if unavailable. */
  quantity: number
  /** The most this product allows in one order right now: min(stock, per-item limit). */
  maxQuantity: number
  /** Price of one, in cents. */
  unitPrice: number
  /** unitPrice × quantity, in cents. */
  lineTotal: number
  issue: CartIssue | null
}

export type PricedCart = {
  lines: PricedLine[]
  /** Sum of line totals in cents (lines with problems count only what can be bought). */
  subtotal: number
  /** Number of purchasable items (sum of `quantity`). */
  itemCount: number
  /** True if any line differs from what the shopper put in the bag. */
  hasIssues: boolean
  /** True if nothing in the bag can be bought. */
  isEmpty: boolean
}

export type PricingOptions = {
  /** "Most of one item per order" from Checkout settings. */
  maxQuantityPerItem: number
}

/**
 * Apply stock, availability and per-item limits to the bag.
 *
 * `products` must contain only products a shopper may see (published, in a
 * visible collection); anything missing from it is reported as unavailable.
 */
export const priceCart = (
  lines: CartLine[],
  products: Product[],
  { maxQuantityPerItem }: PricingOptions,
): PricedCart => {
  const byId = new Map(products.map((product) => [product.id, product]))

  const priced = lines.map((line): PricedLine => {
    const product = byId.get(line.productId) ?? null
    const base = { productId: line.productId, requestedQuantity: line.quantity }

    if (!product) {
      return {
        ...base,
        product: null,
        quantity: 0,
        maxQuantity: 0,
        unitPrice: 0,
        lineTotal: 0,
        issue: 'unavailable',
      }
    }
    const unitPrice = sellingPrice(product)
    if (unitPrice === null) {
      return {
        ...base,
        product,
        quantity: 0,
        maxQuantity: 0,
        unitPrice: 0,
        lineTotal: 0,
        issue: 'no_price',
      }
    }

    const stock = Math.max(0, product.inventory ?? 0)
    const maxQuantity = Math.min(stock, maxQuantityPerItem)
    if (maxQuantity === 0) {
      return {
        ...base,
        product,
        quantity: 0,
        maxQuantity,
        unitPrice,
        lineTotal: 0,
        issue: 'sold_out',
      }
    }

    const quantity = Math.min(line.quantity, maxQuantity)
    return {
      ...base,
      product,
      quantity,
      maxQuantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
      issue: quantity < line.quantity ? 'reduced' : null,
    }
  })

  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0)
  const itemCount = priced.reduce((sum, line) => sum + line.quantity, 0)
  return {
    lines: priced,
    subtotal,
    itemCount,
    hasIssues: priced.some((line) => line.issue !== null),
    isEmpty: itemCount === 0,
  }
}

/** Shopper-facing explanation for a line's issue. */
export const cartIssueMessage = (line: PricedLine): string | null => {
  switch (line.issue) {
    case 'unavailable':
    case 'no_price':
      return 'This item is no longer available.'
    case 'sold_out':
      return 'Sold out.'
    case 'reduced':
      return `Only ${line.maxQuantity} available, so we lowered the quantity.`
    default:
      return null
  }
}
