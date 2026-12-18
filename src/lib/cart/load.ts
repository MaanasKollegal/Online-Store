/**
 * Server half of the bag pricing: fetch the products, then apply the pure
 * rules from ./pricing.ts. Used by src/lib/cart/server.ts (pages) and the
 * order service.
 */
import type { Payload } from 'payload'

import type { Product } from '@/payload-types'
import { visibleProductsWhere } from '@/lib/queries'

import type { CartLine } from './cart'
import { priceCart, type PricedCart, type PricingOptions } from './pricing'

/**
 * Fetch the bag's products, applying the storefront visibility rule
 * (published + visible collection). `depth: 1` populates the photo for the
 * bag's thumbnails.
 */
export const loadCartProducts = async (payload: Payload, ids: number[]): Promise<Product[]> => {
  if (ids.length === 0) return []
  const { docs } = await payload.find({
    collection: 'products',
    where: visibleProductsWhere({ id: { in: ids } }),
    depth: 1,
    limit: ids.length,
    pagination: false,
  })
  return docs
}

/** Convenience: load + price in one call (server only). */
export const loadPricedCart = async (
  payload: Payload,
  lines: CartLine[],
  options: PricingOptions,
): Promise<PricedCart> => {
  const products = await loadCartProducts(
    payload,
    lines.map((line) => line.productId),
  )
  return priceCart(lines, products, options)
}
