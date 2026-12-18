/**
 * Pure catalog helpers: no database access, so they can be imported from both
 * server and client components (and unit-tested without a database).
 * Database queries live in ./queries.ts (server only).
 */
import type { Product } from '@/payload-types'

export const PRODUCTS_PER_PAGE = 12

/** Sort options offered on collection and search pages: URL key → label + Payload sort. */
export const SORT_OPTIONS = {
  newest: { label: 'Newest', sort: '-createdAt' },
  'price-asc': { label: 'Price: low to high', sort: 'priceInUSD' },
  'price-desc': { label: 'Price: high to low', sort: '-priceInUSD' },
  name: { label: 'Name: A to Z', sort: 'title' },
} as const

export type SortKey = keyof typeof SORT_OPTIONS
export const DEFAULT_SORT: SortKey = 'newest'

/**
 * Turn an untrusted ?sort= value into a known key. Looking it up in a
 * whitelist means a visitor can't make the database sort by arbitrary fields.
 */
export const parseSort = (value: unknown): SortKey =>
  // Object.hasOwn (not `in`) so inherited names like "toString" are rejected.
  typeof value === 'string' && Object.hasOwn(SORT_OPTIONS, value)
    ? (value as SortKey)
    : DEFAULT_SORT

/** Parse ?page= into a positive integer (defaults to 1). */
export const parsePage = (value: unknown): number => {
  if (typeof value !== 'string' && typeof value !== 'number') return 1
  const page = Number(value)
  return Number.isInteger(page) && page > 0 && Number.isSafeInteger(page * PRODUCTS_PER_PAGE)
    ? page
    : 1
}

export const LOW_STOCK_THRESHOLD = 3

export const stockStatus = (product: Pick<Product, 'inventory'>): 'in' | 'low' | 'out' => {
  const stock = product.inventory ?? 0
  if (stock <= 0) return 'out'
  if (stock <= LOW_STOCK_THRESHOLD) return 'low'
  return 'in'
}

export type PriceFields = Pick<Product, 'priceInUSDEnabled' | 'priceInUSD'>

/** The admin can disable a USD price without clearing the old amount. */
export const sellingPrice = ({ priceInUSDEnabled, priceInUSD }: PriceFields): number | null =>
  priceInUSDEnabled && priceInUSD != null && Number.isSafeInteger(priceInUSD) && priceInUSD > 0
    ? priceInUSD
    : null

export const isOnSale = (product: PriceFields & Pick<Product, 'compareAtPriceInUSD'>): boolean => {
  const price = sellingPrice(product)
  return (
    price !== null && product.compareAtPriceInUSD != null && product.compareAtPriceInUSD > price
  )
}
