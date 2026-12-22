import Link from 'next/link'

type Props = {
  page: number
  totalPages: number
  /** Other query-string values to keep in the links (e.g. sort, q). */
  params: Record<string, string | undefined>
}

/** Previous / next links for paginated product lists. Renders nothing for a single page. */
export function Pagination({ page, totalPages, params }: Props) {
  if (totalPages <= 1) return null

  const href = (target: number) => {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
    search.set('page', String(target))
    return `?${search.toString()}`
  }

  return (
    <nav
      aria-label="Pages"
      className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:gap-4"
    >
      {page > 1 && (
        <Link className="btn btn-outline" href={href(page - 1)}>
          ← Previous
        </Link>
      )}
      <span className="order-first w-full text-center text-muted sm:order-none sm:w-auto">
        Page {page} of {totalPages}
      </span>
      {page < totalPages && (
        <Link className="btn btn-outline" href={href(page + 1)}>
          Next →
        </Link>
      )}
    </nav>
  )
}
