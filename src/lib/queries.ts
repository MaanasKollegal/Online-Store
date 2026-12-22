/**
 * Storefront data access: every query the shop's pages make, in one place.
 *
 * These run on the server only (React Server Components) and talk to Payload
 * through its Local API: direct function calls into the same Node process,
 * with no HTTP round trip.
 *
 * IMPORTANT: the Local API skips access control by default. Shoppers must only
 * ever see *published* products in *visible* collections, so every product
 * query here goes through `visibleProductsWhere()`. Never query products for
 * the storefront without it.
 *
 * `cache()` (from React) de-duplicates identical calls within one request, so
 * the layout and the page can both call `getSiteSettings()` for one DB query.
 */
import config from '@payload-config'
import { getPayload, type Where } from 'payload'
import { cache } from 'react'

import type { Category, Product, SiteSetting } from '@/payload-types'
// Phase 2 (checkout and orders), kept on separate lines to keep merges simple.
import type { CheckoutSetting, DeliveryMethod, Order } from '@/payload-types'
import { looksLikeAccessToken } from '@/lib/orders/token'

import { DEFAULT_SORT, PRODUCTS_PER_PAGE, SORT_OPTIONS, type SortKey } from './catalog'

export const getPayloadClient = () => getPayload({ config })

/** The rule for "products a shopper may see", as a Payload `where` clause. */
export const visibleProductsWhere = (...extra: Where[]): Where => ({
  and: [
    { _status: { equals: 'published' } },
    // Dot notation queries a field on the related document (a SQL JOIN).
    { 'category.visible': { equals: true } },
    ...extra,
  ],
})

// -----------------------------------------------------------------------------
// Site-wide
// -----------------------------------------------------------------------------

export const getSiteSettings = cache(async (): Promise<SiteSetting> => {
  const payload = await getPayloadClient()
  return payload.findGlobal({ slug: 'site-settings', depth: 1 })
})

/** Visible collections in menu order. */
export const getVisibleCategories = cache(async (): Promise<Category[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'categories',
    where: { visible: { equals: true } },
    sort: ['sortOrder', 'title'],
    depth: 1, // populate cover photos
    limit: 50,
    pagination: false,
  })
  return docs
})

export const getCategoryBySlug = cache(async (slug: string): Promise<Category | null> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'categories',
    where: { and: [{ slug: { equals: slug } }, { visible: { equals: true } }] },
    depth: 1,
    limit: 1,
  })
  return docs[0] ?? null
})

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

type ProductListArgs = {
  categoryId?: number
  sort?: SortKey
  page?: number
  limit?: number
}

/** A page of visible products, optionally within one collection. */
export const getProducts = async ({
  categoryId,
  sort = DEFAULT_SORT,
  page = 1,
  limit = PRODUCTS_PER_PAGE,
}: ProductListArgs = {}) => {
  const payload = await getPayloadClient()
  return payload.find({
    collection: 'products',
    where: visibleProductsWhere(...(categoryId ? [{ category: { equals: categoryId } }] : [])),
    sort: [SORT_OPTIONS[sort].sort, 'id'],
    page,
    limit,
    depth: 1, // populate category + gallery images in the same call
  })
}

/**
 * Products for the home page: up to `limit` featured products, or the newest
 * ones if nothing is featured yet (so the home page never looks empty).
 */
export const getHomeProducts = async (
  limit = 8,
): Promise<{ products: Product[]; isFallback: boolean }> => {
  const payload = await getPayloadClient()
  const featured = await payload.find({
    collection: 'products',
    where: visibleProductsWhere({ featured: { equals: true } }),
    sort: '-createdAt',
    limit,
    depth: 1,
  })
  if (featured.docs.length > 0) return { products: featured.docs, isFallback: false }

  const newest = await getProducts({ limit })
  return { products: newest.docs, isFallback: true }
}

export const getProductBySlug = cache(async (slug: string): Promise<Product | null> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: visibleProductsWhere({ slug: { equals: slug } }),
    depth: 1,
    limit: 1,
  })
  return docs[0] ?? null
})

/** "You may also like": other visible products from the same collection. */
export const getRelatedProducts = async (product: Product, limit = 4): Promise<Product[]> => {
  const categoryId = typeof product.category === 'object' ? product.category.id : product.category
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: visibleProductsWhere(
      { category: { equals: categoryId } },
      { id: { not_equals: product.id } },
    ),
    sort: '-createdAt',
    limit,
    depth: 1,
  })
  return docs
}

/**
 * Require every word, but allow different words to match different fields.
 * For example, "clothing linen" can match the collection and the product name.
 */
export const searchProducts = async (query: string, { sort = DEFAULT_SORT, page = 1 } = {}) => {
  const payload = await getPayloadClient()
  const words = [...new Set(query.trim().split(/\s+/))]
  const matches = words.map((word): Where => ({
    or: [
      { title: { like: word } },
      { shortDescription: { like: word } },
      { 'category.title': { like: word } },
    ],
  }))
  return payload.find({
    collection: 'products',
    where: visibleProductsWhere(...matches),
    sort: [SORT_OPTIONS[sort].sort, 'id'],
    page,
    limit: PRODUCTS_PER_PAGE,
    depth: 1,
  })
}

// -----------------------------------------------------------------------------
// Checkout and orders (Phase 2)
// -----------------------------------------------------------------------------

/** Ordering rules: paused?, payment instructions, per-item limit. */
export const getCheckoutSettings = cache(async (): Promise<CheckoutSetting> => {
  const payload = await getPayloadClient()
  return payload.findGlobal({ slug: 'checkout-settings', depth: 0 })
})

/** Delivery options offered at checkout, in the admin's chosen order. */
export const getActiveDeliveryMethods = cache(async (): Promise<DeliveryMethod[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'delivery-methods',
    where: { active: { equals: true } },
    sort: ['sortOrder', 'name'],
    depth: 0,
    limit: 50,
    pagination: false,
  })
  return docs
})

/**
 * The order behind a confirmation link (/orders/<token>), or null.
 *
 * The token is the only credential a guest has, so this is the one place that
 * reads an order for a shopper. Malformed tokens are rejected before querying.
 */
export const getOrderByToken = cache(async (token: string): Promise<Order | null> => {
  if (!looksLikeAccessToken(token)) return null
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'orders',
    where: { accessToken: { equals: token } },
    depth: 2, // order → product → photo, for the item thumbnails
    limit: 1,
    pagination: false,
  })
  return docs[0] ?? null
})
