/**
 * Structured data (JSON-LD, https://schema.org) for search engines.
 *
 * Structured data is a machine-readable description of what a page is about,
 * hidden in a `<script type="application/ld+json">` tag (see
 * src/components/JsonLd.tsx). Shoppers never see it. Google uses it for "rich
 * results": the price and "In stock" under a product link, the breadcrumb
 * trail instead of a raw URL, and the store's name and logo in its knowledge
 * panel.
 *
 * Every builder here is a pure function: data in, plain object out, no
 * database or React. That keeps them easy to unit-test
 * (tests/int/seo.int.spec.ts) and to check by eye. All URLs are absolute,
 * because structured data has no notion of "the current site".
 *
 * Check a live page with Google's Rich Results Test
 * (https://search.google.com/test/rich-results) or the generic validator
 * (https://validator.schema.org) once the store is online.
 */
import type { Product, SiteSetting } from '@/payload-types'

import { stockStatus } from './catalog'
import { asMedia, mediaUrl } from './media'
import { STORE_CURRENCY } from './money'
import { absoluteUrl, defaultDescription, galleryImages, seoImageUrl } from './seo'

const SCHEMA_CONTEXT = 'https://schema.org'

/**
 * Stable identifiers for the store and the website, so the two home-page
 * objects can point at each other (`publisher: { '@id': ... }`) instead of
 * repeating the organisation's details. The "#fragment" form is the usual
 * convention: it names a thing, not a page section.
 */
const organizationId = () => absoluteUrl('/#organization')
const websiteId = () => absoluteUrl('/#website')

// -----------------------------------------------------------------------------
// Product
// -----------------------------------------------------------------------------

/** schema.org values for stock. Google only needs these two for this store. */
export type SchemaAvailability = 'https://schema.org/InStock' | 'https://schema.org/OutOfStock'

export type OfferJsonLd = {
  '@type': 'Offer'
  url: string
  /** Decimal string in dollars ("24.00"), never cents. */
  price: string
  priceCurrency: string
  availability: SchemaAvailability
  itemCondition: 'https://schema.org/NewCondition'
  seller: { '@type': 'Organization'; name: string }
}

export type ProductJsonLd = {
  '@context': typeof SCHEMA_CONTEXT
  '@type': 'Product'
  name: string
  description?: string
  image?: string[]
  url: string
  brand: { '@type': 'Brand'; name: string }
  category?: string
  offers?: OfferJsonLd
}

/**
 * A price in cents as the decimal string schema.org expects: 2400 → "24.00",
 * 1999 → "19.99", 5 → "0.05".
 *
 * Done with integer arithmetic rather than `(cents / 100).toFixed(2)`, which
 * goes through floating point (e.g. 1.005 can't be stored exactly). No "$" and
 * no thousands separator: Google reads `price` as a plain number and takes the
 * currency from `priceCurrency`.
 */
export const priceToDecimalString = (cents: number): string => {
  const whole = Math.round(cents) // defensive: prices are stored as integers
  const sign = whole < 0 ? '-' : ''
  const abs = Math.abs(whole)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/**
 * Stock level → schema.org availability. "Only a few left" still counts as in
 * stock (the shopper can buy it); only 0 is out of stock. Uses the same
 * `stockStatus()` as the "In stock / Sold out" label on the page, so the two
 * can never disagree.
 */
export const schemaAvailability = (product: Pick<Product, 'inventory'>): SchemaAvailability =>
  stockStatus(product) === 'out' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock'

/**
 * Product structured data for /products/<slug>.
 *
 * Google docs:
 *   - Product snippets (price, stock in normal results):
 *     https://developers.google.com/search/docs/appearance/structured-data/product-snippet
 *   - Merchant listings (Shopping tab, Google Images "product" badge):
 *     https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
 *
 * `offers` is left out when the product has no price yet: an offer without a
 * price is invalid and would show as an error in Search Console.
 *
 * Expects the product as returned by the storefront queries (`depth: 1`), so
 * the gallery images and the collection are populated objects.
 */
export const productJsonLd = (
  product: Product,
  settings: Pick<SiteSetting, 'storeName'>,
): ProductJsonLd => {
  const url = absoluteUrl(`/products/${product.slug}`)
  const images = galleryImages(product).map(seoImageUrl)
  const category = typeof product.category === 'object' ? product.category.title : undefined

  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'Product',
    name: product.title,
    ...(product.shortDescription ? { description: product.shortDescription } : {}),
    ...(images.length > 0 ? { image: images } : {}),
    url,
    // A home business sells its own goods, so the store is the brand.
    brand: { '@type': 'Brand', name: settings.storeName },
    ...(category ? { category } : {}),
    ...(product.priceInUSD != null
      ? {
          offers: {
            '@type': 'Offer',
            url,
            price: priceToDecimalString(product.priceInUSD),
            priceCurrency: STORE_CURRENCY,
            availability: schemaAvailability(product),
            itemCondition: 'https://schema.org/NewCondition',
            seller: { '@type': 'Organization', name: settings.storeName },
          },
        }
      : {}),
  }
}

// -----------------------------------------------------------------------------
// Organization (the store) and WebSite, for the home page
// -----------------------------------------------------------------------------

export type OrganizationJsonLd = {
  '@context': typeof SCHEMA_CONTEXT
  '@type': 'OnlineStore'
  '@id': string
  name: string
  url: string
  logo?: string
  description?: string
  email?: string
  sameAs?: string[]
  areaServed: { '@type': 'State'; name: string }
}

/**
 * The store itself, on the home page.
 *
 * `OnlineStore` is a more specific kind of schema.org `Organization`, which
 * Google recommends for shops that sell online:
 * https://developers.google.com/search/docs/appearance/structured-data/organization
 *
 * - `logo`: the original upload (not a resized WebP copy), so a transparent
 *   PNG keeps its transparency. Google shows it in the knowledge panel.
 * - `sameAs`: the store's other official profiles (Instagram). Helps Google
 *   connect the website and the Instagram account as one business.
 * - `areaServed`: the store only delivers within California.
 * - No street address on purpose: this is a home business.
 */
export const organizationJsonLd = (settings: SiteSetting): OrganizationJsonLd => {
  const logo = asMedia(settings.logo)
  const logoUrl = logo ? mediaUrl(logo) : ''
  const description = defaultDescription(settings)

  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'OnlineStore',
    '@id': organizationId(),
    name: settings.storeName,
    url: absoluteUrl('/'),
    ...(logoUrl ? { logo: absoluteUrl(logoUrl) } : {}),
    ...(description ? { description } : {}),
    ...(settings.contactEmail ? { email: settings.contactEmail } : {}),
    ...(settings.instagramUrl ? { sameAs: [settings.instagramUrl] } : {}),
    areaServed: { '@type': 'State', name: 'California' },
  }
}

export type WebSiteJsonLd = {
  '@context': typeof SCHEMA_CONTEXT
  '@type': 'WebSite'
  '@id': string
  name: string
  url: string
  inLanguage: string
  publisher: { '@id': string }
}

/**
 * The website, on the home page. Google uses `WebSite.name` as the "site
 * name" shown above each result (instead of the bare domain):
 * https://developers.google.com/search/docs/appearance/site-names
 *
 * No `potentialAction` SearchAction: Google retired the "sitelinks search
 * box" that used it (late 2024), so it would be dead weight.
 */
export const websiteJsonLd = (settings: Pick<SiteSetting, 'storeName'>): WebSiteJsonLd => ({
  '@context': SCHEMA_CONTEXT,
  '@type': 'WebSite',
  '@id': websiteId(),
  name: settings.storeName,
  url: absoluteUrl('/'),
  inLanguage: 'en-US',
  publisher: { '@id': organizationId() },
})

// -----------------------------------------------------------------------------
// Breadcrumbs
// -----------------------------------------------------------------------------

/** One step of a breadcrumb trail: the visible label and the page's path. */
export type BreadcrumbItem = { name: string; path: string }

export type BreadcrumbJsonLd = {
  '@context': typeof SCHEMA_CONTEXT
  '@type': 'BreadcrumbList'
  itemListElement: {
    '@type': 'ListItem'
    position: number
    name: string
    item: string
  }[]
}

/**
 * Breadcrumb trail, e.g. Home › Sauces › Garlic Chili Crisp. Google may show
 * it in results instead of the URL:
 * https://developers.google.com/search/docs/appearance/structured-data/breadcrumb
 *
 * Positions start at 1 (schema.org's rule, not 0). Pass the same steps the
 * page shows in its visible breadcrumb `<nav>`, ending with the page itself.
 */
export const breadcrumbJsonLd = (items: BreadcrumbItem[]): BreadcrumbJsonLd => ({
  '@context': SCHEMA_CONTEXT,
  '@type': 'BreadcrumbList',
  itemListElement: items.map((crumb, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: crumb.name,
    item: absoluteUrl(crumb.path),
  })),
})
