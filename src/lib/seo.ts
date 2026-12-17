/**
 * SEO helpers: absolute URLs, page metadata (title, description, canonical
 * URL, Open Graph and Twitter cards), link preview images and JSON-LD
 * serialisation.
 *
 * Why a helper instead of writing `metadata` objects by hand in each page:
 * Next.js merges metadata from the layout and the page **shallowly**. If a
 * page sets `openGraph: { images }`, it replaces the layout's whole
 * `openGraph` object, and the site name, locale and type disappear from link
 * previews. `pageMetadata()` always builds the complete objects.
 *
 * Everything here is a pure function of its arguments and of two environment
 * variables (NEXT_PUBLIC_SERVER_URL, ALLOW_SEARCH_INDEXING), so it can be
 * unit-tested without a database (tests/int/seo.int.spec.ts).
 *
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md
 */
import type { Metadata } from 'next'

import type { Media, Product, SiteSetting } from '@/payload-types'

import { asMedia, mediaUrl } from './media'

// -----------------------------------------------------------------------------
// URLs
// -----------------------------------------------------------------------------

/**
 * The public address of the store, without a trailing slash, from
 * NEXT_PUBLIC_SERVER_URL (.env). Search engines need absolute URLs in the
 * sitemap, canonical links and structured data, so set this to the real
 * domain (https://...) when the store goes live.
 *
 * Read on every call (not once at import) so tests can change the variable.
 * Note that Next.js copies NEXT_PUBLIC_* values into the build, so on a
 * server, changing it means rebuilding (`npm run build`).
 */
export const siteUrl = (): string =>
  (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '')

/** Turn a path ("/products/x") or an already absolute URL into an absolute URL. */
export const absoluteUrl = (pathOrUrl = '/'): string => new URL(pathOrUrl, `${siteUrl()}/`).href

/**
 * Whether search engines may index the site. Set ALLOW_SEARCH_INDEXING=false
 * in .env on a test/staging server so it never shows up in Google; leave it
 * unset (or "true") on the live store.
 *
 * Used by robots.txt (src/app/robots.ts), the layout's default metadata and
 * `pageMetadata()`. Not a NEXT_PUBLIC_ variable, so it is read when the
 * request is handled and can be changed with a restart, without a rebuild.
 */
export const allowIndexing = (): boolean => process.env.ALLOW_SEARCH_INDEXING !== 'false'

/**
 * The `robots` metadata used on every page while indexing is switched off:
 * "noindex, nofollow". Shared by the layout and `pageMetadata()` so a page
 * can never accidentally re-enable indexing on a staging server (a page's
 * `robots` replaces the layout's, because metadata merges shallowly).
 */
export const NO_INDEXING_ROBOTS = { index: false, follow: false } as const

// -----------------------------------------------------------------------------
// Link preview images
// -----------------------------------------------------------------------------

/**
 * Path of the generated share card (store name on the brand colour), used
 * when Site settings has no "Link preview image". Served by
 * src/app/(frontend)/og-image/route.tsx at 1200 × 630.
 */
export const GENERATED_SHARE_IMAGE_PATH = '/og-image'

export type ShareImage = { url: string; alt: string; width?: number; height?: number }

/**
 * The absolute URL search engines and link previews should use for an
 * uploaded photo: the 1280px "large" WebP copy (falls back to the original
 * if that size doesn't exist). One URL everywhere (Open Graph, JSON-LD,
 * sitemap) lets Google treat it as one image instead of three.
 */
export const seoImageUrl = (media: Media): string => absoluteUrl(mediaUrl(media, 'large'))

/**
 * A product's gallery photos, in gallery order, as Media documents.
 *
 * The gallery is only populated when the query used `depth >= 1`; unpopulated
 * entries (plain IDs) and deleted images are skipped rather than producing
 * broken URLs.
 */
export const galleryImages = (product: Pick<Product, 'gallery'>): Media[] =>
  (product.gallery ?? []).map((item) => asMedia(item.image)).filter((m): m is Media => m !== null)

/** An uploaded image as a share image, preferring the 1280px "large" size. */
export const mediaShareImage = (media: Media | null): ShareImage | null => {
  if (!media) return null
  const large = media.sizes?.large
  const useLarge = Boolean(large?.url)
  return {
    url: seoImageUrl(media),
    alt: media.alt,
    width: (useLarge ? large?.width : media.width) ?? undefined,
    height: (useLarge ? large?.height : media.height) ?? undefined,
  }
}

/**
 * The store-wide link preview image: the "Link preview image" from Site
 * settings, else the home page hero photo, else the generated card.
 * (The logo is not used: logos are usually small and square-ish, and get
 * cropped badly in wide previews.)
 */
export const defaultShareImage = (settings: SiteSetting): ShareImage =>
  mediaShareImage(asMedia(settings.shareImage)) ??
  mediaShareImage(asMedia(settings.heroImage)) ?? {
    url: absoluteUrl(GENERATED_SHARE_IMAGE_PATH),
    alt: settings.storeName,
    width: 1200,
    height: 630,
  }

/** The description used when a page has none of its own. */
export const defaultDescription = (settings: SiteSetting): string | undefined =>
  settings.seoDescription || settings.tagline || undefined

// -----------------------------------------------------------------------------
// Generated share card helpers (used by src/app/(frontend)/og-image/route.tsx)
// -----------------------------------------------------------------------------
// Kept here, outside the route, because they are pure and worth unit-testing.

/** The accent colour Site settings starts with (src/globals/SiteSettings.ts). */
export const DEFAULT_ACCENT_COLOR = '#8A4B3C'

/**
 * `value` if it is a #RRGGBB colour, else `fallback`.
 *
 * Site settings already validates the accent colour on save, but the share
 * card must never fail to render (a broken image means a link preview with no
 * picture), so it re-checks instead of trusting the database.
 */
export const safeHexColor = (
  value: string | null | undefined,
  fallback: string = DEFAULT_ACCENT_COLOR,
): string => (value && /^#[0-9A-Fa-f]{6}$/.test(value) ? value : fallback)

/** Near-black used for text on light accent colours (matches the storefront's ink colour family). */
export const DARK_TEXT_COLOR = '#1F1B16'

/**
 * White or near-black, whichever is easier to read on `background` (#RRGGBB).
 *
 * Uses the WCAG 2 contrast formula: convert each channel to linear light,
 * weight them by how bright the eye perceives them (green most, blue least),
 * then compare the contrast ratio of each text colour against the background.
 * So a pale pink accent gets dark text and a deep burgundy gets white text,
 * whatever colour the owner picks.
 * https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
 */
export const readableTextColor = (background: string): '#FFFFFF' | typeof DARK_TEXT_COLOR => {
  const luminance = (hex: string): number => {
    const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

  const bg = luminance(safeHexColor(background))
  const onWhite = contrast(bg, 1) // white has luminance 1
  const onDark = contrast(bg, luminance(DARK_TEXT_COLOR))
  return onWhite >= onDark ? '#FFFFFF' : DARK_TEXT_COLOR
}

/**
 * Clean up a piece of text for the share card: remove emoji, collapse
 * whitespace, and cut it at `maxLength` characters with "…".
 *
 * Why remove emoji: the image renderer (Satori) has no emoji font built in and
 * downloads each emoji's picture from a CDN while drawing. If that download
 * fails or is slow, the whole image fails, and the link preview has no
 * picture at all. A store name without its 🌶️ is better than no preview.
 * Why cut: there is room for about two lines; overflowing text would be
 * clipped mid-letter instead.
 */
export const shareCardText = (value: string | null | undefined, maxLength: number): string => {
  const text = (value ?? '')
    .replace(
      /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0F\u20E3]/gu,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
  // Array.from counts characters, not UTF-16 units, so accents aren't split.
  const chars = Array.from(text)
  return chars.length <= maxLength
    ? text
    : `${chars
        .slice(0, maxLength - 1)
        .join('')
        .trimEnd()}…`
}

/**
 * "Clothing · Sauces · Jewelry" from the visible collection titles, in menu
 * order. At most `max` titles (a share card has room for one short line);
 * extra collections become "& more". Empty string when there are none.
 */
export const collectionsLine = (titles: string[], max = 4): string => {
  const clean = titles.map((t) => t.trim()).filter(Boolean)
  if (clean.length <= max) return clean.join(' · ')
  return `${clean.slice(0, max).join(' · ')} & more`
}

// -----------------------------------------------------------------------------
// Page metadata
// -----------------------------------------------------------------------------

export type PageMetadataInput = {
  /** Page title without the store name; the layout's template adds " · Store". Omit on the home page. */
  title?: string
  /** Shown in Google results and link previews. Falls back to the store description. */
  description?: string | null
  /** The page's own path, e.g. "/products/linen-dress". Becomes the canonical URL. */
  path: string
  /** Images for link previews. Falls back to the store-wide share image. */
  images?: ShareImage[]
  /** Open Graph type: "website" for most pages, "article" for info pages. */
  type?: 'website' | 'article'
  /** Ask search engines not to index this page (e.g. search results). */
  noIndex?: boolean
}

/**
 * Complete metadata for one storefront page.
 *
 * - `alternates.canonical` tells Google which URL is "the" address of the page,
 *   so variants (?sort=price-asc, tracking parameters added by WhatsApp or
 *   Instagram, http vs https) are counted as one page instead of duplicates.
 * - `openGraph` drives link previews on WhatsApp, iMessage, Facebook and
 *   Instagram; `twitter` the same on X. Both are complete objects (see the
 *   comment at the top of this file).
 * - URLs are made absolute here rather than relying on the layout's
 *   `metadataBase`, so the result is correct wherever it is used and easy to test.
 *
 * @example
 *   export async function generateMetadata(): Promise<Metadata> {
 *     const settings = await getSiteSettings()
 *     return pageMetadata(settings, { title: 'Delivery', path: '/delivery' })
 *   }
 */
export const pageMetadata = (
  settings: SiteSetting,
  { title, description, path, images, type = 'website', noIndex = false }: PageMetadataInput,
): Metadata => {
  const resolvedDescription = description || defaultDescription(settings)
  const resolvedImages = images && images.length > 0 ? images : [defaultShareImage(settings)]
  // Social cards show the bare page title; the store name appears as `siteName`.
  const socialTitle = title ?? settings.storeName
  const url = absoluteUrl(path)

  // A page's `robots` replaces the layout's (shallow merge), so the "indexing
  // switched off" rule is applied here too, and it wins over `noIndex`.
  // `noIndex` pages keep `follow: true`: e.g. search results shouldn't be in
  // Google, but the product links on them are fine to follow.
  const robots = !allowIndexing()
    ? { robots: { ...NO_INDEXING_ROBOTS } }
    : noIndex
      ? { robots: { index: false, follow: true } }
      : {}

  return {
    ...(title ? { title } : {}),
    description: resolvedDescription,
    alternates: { canonical: url },
    openGraph: {
      type,
      siteName: settings.storeName,
      locale: 'en_US',
      url,
      title: socialTitle,
      description: resolvedDescription,
      images: resolvedImages,
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: resolvedDescription,
      images: resolvedImages.map((image) => image.url),
    },
    ...robots,
  }
}

// -----------------------------------------------------------------------------
// Structured data (JSON-LD)
// -----------------------------------------------------------------------------
// The builders for each schema.org type live in ./structuredData.ts.

/**
 * Serialise structured data for a `<script type="application/ld+json">` tag.
 *
 * `JSON.stringify` alone is not safe inside HTML: a product name containing
 * `</script>` would end the tag early and let the rest run as HTML (XSS).
 * Escaping every `<` as `\u003c` keeps the JSON identical for parsers but
 * makes it impossible to close the tag. (Recommended in Next.js's JSON-LD guide.)
 */
export const serializeJsonLd = (data: unknown): string =>
  JSON.stringify(data).replace(/</g, '\\u003c')
