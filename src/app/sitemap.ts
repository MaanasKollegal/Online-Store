import type { MetadataRoute } from 'next'

import { CONTACT_PAGE_SLUG, pagePath } from '@/lib/pages'
import {
  getPublishedPages,
  getSiteSettings,
  getSitemapProducts,
  getVisibleCategories,
} from '@/lib/queries'
import { absoluteUrl, galleryImages, seoImageUrl } from '@/lib/seo'

/**
 * /sitemap.xml: the list of every public page, for search engines.
 *
 * A sitemap doesn't make Google index a page, but it tells crawlers which URLs
 * exist and when each last changed, so new products are found within days
 * instead of whenever a crawler happens to follow a link. The image entries
 * (`images`) also get product photos into Google Images.
 *
 * Lives at the app root, outside the (frontend) route group, because metadata
 * files like this one must be at the root of `app/` to be served at
 * /sitemap.xml. robots.txt (./robots.ts) points crawlers here.
 *
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/sitemap.md
 */

/**
 * Build the sitemap on every request instead of once at build time.
 *
 * `sitemap.ts` is a special route handler that Next.js caches by default (it
 * would be generated during `npm run build` and never change). The store's
 * products change in the admin all the time, so the "dynamic config option"
 * from the docs above turns that off. It is a handful of light queries, and
 * crawlers fetch it a few times a day at most.
 */
export const dynamic = 'force-dynamic'

/**
 * The most recent of several timestamps (ISO strings from Payload), or
 * undefined when none is set. A page's "last modified" is the latest change
 * to anything shown on it, e.g. a collection page changes when one of its
 * products does.
 */
const latest = (...dates: (string | null | undefined)[]): Date | undefined => {
  const times = dates
    .filter((d): d is string => Boolean(d))
    .map((d) => new Date(d).getTime())
    .filter((t) => !Number.isNaN(t))
  return times.length > 0 ? new Date(Math.max(...times)) : undefined
}

/** A sitemap entry, leaving `lastModified` out when it is unknown (rather than writing an invalid date). */
const entry = (
  path: string,
  lastModified: Date | undefined,
  images?: string[],
): MetadataRoute.Sitemap[number] => ({
  url: absoluteUrl(path),
  ...(lastModified ? { lastModified } : {}),
  ...(images && images.length > 0 ? { images } : {}),
})

/*
 * No `changeFrequency` or `priority`: Google has said it ignores both, and an
 * accurate `lastModified` is what it actually uses.
 *
 * XML safety: Next.js writes these URLs into the XML without escaping. That is
 * fine here because every URL comes from `absoluteUrl()` (a WHATWG URL) with
 * slugs limited to a-z, 0-9 and "-", and Payload percent-encodes upload file
 * names, so no "&", "<" or quote can appear.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [settings, categories, pages, products] = await Promise.all([
    getSiteSettings(),
    getVisibleCategories(),
    getPublishedPages(),
    getSitemapProducts(),
  ])

  // Latest product change per collection, for the collection pages' dates.
  const latestProductByCategory = new Map<number, string>()
  for (const product of products) {
    const categoryId = typeof product.category === 'object' ? product.category.id : product.category
    const current = latestProductByCategory.get(categoryId)
    if (!current || product.updatedAt > current) {
      latestProductByCategory.set(categoryId, product.updatedAt)
    }
  }

  const contactPage = pages.find((page) => page.slug === CONTACT_PAGE_SLUG)

  const entries: MetadataRoute.Sitemap = [
    // Home shows settings text, collections and the newest/featured products.
    // `products` is sorted newest change first, so products[0] is the latest.
    entry(
      '/',
      latest(settings.updatedAt, products[0]?.updatedAt, ...categories.map((c) => c.updatedAt)),
    ),
    // About text and contact details come from Site settings.
    entry('/about', latest(settings.updatedAt)),
    // /contact is a fixed route: always listed, whether or not the "contact"
    // page doc (its intro text) exists. Its details come from Site settings.
    entry('/contact', latest(contactPage?.updatedAt, settings.updatedAt)),

    // Info pages (Delivery, Returns, FAQ, ...) at /<slug>, including ones not
    // linked from the footer. The "contact" doc is skipped: it is not a page
    // of its own, it is the intro of /contact (listed above).
    ...pages
      .filter((page) => page.slug !== CONTACT_PAGE_SLUG)
      .map((page) => entry(pagePath(page.slug), latest(page.updatedAt))),

    // Visible collections only (hidden ones 404).
    ...categories.map((category) =>
      entry(
        `/shop/${category.slug}`,
        latest(category.updatedAt, latestProductByCategory.get(category.id)),
      ),
    ),

    // Visible products, with their gallery photos for Google Images.
    ...products.map((product) =>
      entry(
        `/products/${product.slug}`,
        latest(product.updatedAt),
        galleryImages(product).map(seoImageUrl),
      ),
    ),
  ]

  // Safety net: list each URL once even if, say, an old page doc has a slug
  // that clashes with a fixed route. Duplicate URLs make Search Console warn.
  const seen = new Set<string>()
  return entries.filter(({ url }) => {
    if (seen.has(url)) return false
    seen.add(url)
    return true
  })
}
