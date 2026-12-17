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

import type { Category, Page, Product, SiteSetting } from '@/payload-types'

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
// Info pages (Delivery, Returns, FAQ, Privacy, Terms, Contact intro)
// -----------------------------------------------------------------------------
// Pages have drafts, and the Local API skips access control, so every query
// here filters for `_status: published` itself. Drafts are never shown.

/** A published page by slug, or null (the page then 404s). */
export const getPageBySlug = cache(async (slug: string): Promise<Page | null> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'pages',
    where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    depth: 1,
    limit: 1,
  })
  return docs[0] ?? null
})

/** Just what the footer and the sitemap need about a page. */
export type PageLink = Pick<Page, 'id' | 'title' | 'slug' | 'footerColumn' | 'updatedAt'>

/** Every published page, in footer order (sortOrder, then title). */
export const getPublishedPages = cache(async (): Promise<PageLink[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'pages',
    where: { _status: { equals: 'published' } },
    sort: ['sortOrder', 'title'],
    // `select` fetches only these columns: no rich text for a list of links.
    select: { title: true, slug: true, footerColumn: true, updatedAt: true },
    limit: 100,
    pagination: false,
  })
  return docs as PageLink[]
})

// -----------------------------------------------------------------------------
// Sitemap
// -----------------------------------------------------------------------------
// src/app/sitemap.ts also reuses getVisibleCategories() and getPublishedPages()
// above, so the "which collections/pages are public" rules stay in one place.

/**
 * The most products the sitemap lists.
 *
 * Google accepts up to 50,000 URLs per sitemap file, and a home business has a
 * few hundred products at most, so this is not a real limit: it is a safety
 * net so one sitemap request can never load an unbounded number of rows into
 * memory (e.g. after a bad bulk import). If the catalog ever approached it,
 * the sitemap would be split into several files with `generateSitemaps`.
 */
export const SITEMAP_PRODUCT_LIMIT = 5000

/** Just what the sitemap needs about a product. */
export type SitemapProduct = Pick<Product, 'id' | 'slug' | 'updatedAt' | 'category' | 'gallery'>

/**
 * Every product a shopper may see (the visibility rule), newest change first,
 * with only the columns the sitemap uses.
 *
 * Kept light on purpose, because crawlers fetch the sitemap often:
 * - `select` loads only these fields: no descriptions, prices or stock.
 * - `depth: 1` populates the gallery images (their URLs go into the image
 *   sitemap) and the collection; `populate` then limits those related
 *   documents to the few fields needed (`filename` is required for Payload to
 *   compute an upload's `url`).
 * - `pagination: false` skips the extra COUNT(*) query that paginated results
 *   need; `limit` still caps the number of rows.
 */
export const getSitemapProducts = async (): Promise<SitemapProduct[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: visibleProductsWhere(),
    select: { slug: true, updatedAt: true, category: true, gallery: true },
    depth: 1,
    populate: {
      media: { alt: true, url: true, filename: true, sizes: { large: { url: true } } },
      categories: { slug: true },
    },
    sort: '-updatedAt',
    limit: SITEMAP_PRODUCT_LIMIT,
    pagination: false,
  })
  return docs as SitemapProduct[]
}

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
    sort: SORT_OPTIONS[sort].sort,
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
 * Case-insensitive search over name, short description and collection name.
 * `like` matches anywhere in the text. Fine for hundreds of products; a large
 * catalog would move to full-text search.
 */
export const searchProducts = async (query: string, { sort = DEFAULT_SORT, page = 1 } = {}) => {
  const payload = await getPayloadClient()
  return payload.find({
    collection: 'products',
    where: visibleProductsWhere({
      or: [
        { title: { like: query } },
        { shortDescription: { like: query } },
        { 'category.title': { like: query } },
      ],
    }),
    sort: SORT_OPTIONS[sort].sort,
    page,
    limit: PRODUCTS_PER_PAGE,
    depth: 1,
  })
}
