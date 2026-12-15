import { notFound } from 'next/navigation'

/**
 * Catch-all for storefront URLs that match no page (e.g. /typo).
 *
 * This app has two root layouts, the storefront's and the Payload admin's, so
 * Next.js has no single root `app/not-found.tsx` for unmatched URLs and would
 * show its plain default 404. Matching them here and calling `notFound()`
 * shows our own not-found.tsx inside the storefront header and footer instead.
 *
 * Route priority keeps this from shadowing anything: static segments such as
 * /admin, /api and /shop always win over a dynamic catch-all.
 */
export default function UnknownPage() {
  notFound()
}
