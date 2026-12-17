import { notFound } from 'next/navigation'

/**
 * Catch-all for storefront URLs with two or more segments that match no page
 * (e.g. /typo/again, /shop-old/dresses/linen).
 *
 * This app has two root layouts, the storefront's and the Payload admin's, so
 * Next.js has no single root `app/not-found.tsx` for unmatched URLs and would
 * show its plain default 404. Matching them here and calling `notFound()`
 * shows our own not-found.tsx inside the storefront header and footer instead.
 *
 * Route priority (most specific wins) decides what lands here:
 *
 *   /admin, /api, /shop/x, /about  → static segments always win
 *   /delivery, /typo               → [slug]/page.tsx (the info pages), which
 *                                    itself calls notFound() for unknown slugs
 *   /a/b, /typo/again              → this file
 *
 * So one-segment typos no longer reach this file, but it is still needed for
 * longer ones: [slug] only ever matches exactly one segment.
 */
export default function UnknownPage() {
  notFound()
}
