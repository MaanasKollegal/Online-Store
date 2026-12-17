/**
 * Rules for the admin-editable info pages (Delivery, Returns, FAQ, Privacy,
 * Terms, ...) stored in the `pages` collection (src/collections/Pages.ts).
 *
 * This file has no database or server imports, so the collection config, the
 * storefront and the tests can all share it.
 */

/**
 * Where a page's link appears in the site footer (the `footerColumn` field).
 *
 *   help   → the "Help" column (Delivery, Returns, FAQ, Contact)
 *   legal  → the small links in the footer's bottom bar (Privacy, Terms)
 *   none   → not linked from the footer (reach it by URL or from other pages)
 */
export const FOOTER_COLUMNS = [
  { label: 'Help column', value: 'help' },
  { label: 'Legal links (bottom bar)', value: 'legal' },
  { label: 'Not in footer', value: 'none' },
] as const

export type FooterColumn = (typeof FOOTER_COLUMNS)[number]['value']

/**
 * Slugs a page may NOT use, because the URL `/<slug>` already belongs to
 * something else. Pages are served at the top level (`/delivery`, `/faq`), and
 * in Next.js a fixed route such as `/about` or `/shop` always wins over the
 * dynamic `/[slug]` route, so a page with one of these slugs could never be
 * opened.
 *
 * Includes routes planned for later phases (cart, checkout, orders, account)
 * so a page created now can't block them.
 *
 * `contact` is deliberately NOT reserved: the page with slug `contact`
 * supplies the intro text of the Contact page (`/contact`), which adds the
 * contact form and details below it.
 */
export const RESERVED_PAGE_SLUGS = [
  // Existing storefront routes
  'about',
  'products',
  'search',
  'shop',
  // Payload and Next.js
  'admin',
  'api',
  'media',
  '_next',
  // SEO files and the generated share image
  'og-image',
  'robots.txt',
  'sitemap.xml',
  // Planned for later phases
  'account',
  'cart',
  'checkout',
  'login',
  'logout',
  'order',
  'orders',
] as const

/** The slug of the page whose text appears at the top of /contact. */
export const CONTACT_PAGE_SLUG = 'contact'

/** Lowercase letters and digits, separated by single hyphens: "delivery-and-pickup". */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Validates a page slug. Returns `true` when it is fine, or an error message
 * that the admin panel shows under the field.
 *
 * Used as the `validate` function of the Pages collection's slug field.
 */
export const validatePageSlug = (value: string | null | undefined): true | string => {
  if (!value) return 'A slug is required. It becomes the page address, e.g. "delivery".'
  if (!SLUG_PATTERN.test(value)) {
    return 'Use lowercase letters, numbers and single hyphens only, e.g. "delivery-and-pickup".'
  }
  if ((RESERVED_PAGE_SLUGS as readonly string[]).includes(value)) {
    return `"/${value}" is already used by the store. Choose another slug, e.g. "${value}-info".`
  }
  return true
}

/** The storefront URL of a page. */
export const pagePath = (slug: string) => `/${slug}`
