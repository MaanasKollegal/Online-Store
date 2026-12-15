import Link from 'next/link'

/**
 * Shown when a page calls `notFound()` (unknown product, hidden collection)
 * and for URLs that match no route. It renders inside the storefront layout,
 * so the header and footer stay.
 */
export default function NotFound() {
  return (
    <div className="container-page max-w-xl py-20 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mb-3 text-3xl">We couldn’t find that page</h1>
      <p className="mb-6 text-muted">
        It may have sold out and been taken down, or the link may be mistyped.
      </p>
      <Link className="btn" href="/">
        Back to the shop
      </Link>
    </div>
  )
}
