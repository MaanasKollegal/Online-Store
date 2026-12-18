import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { Pagination } from '@/components/Pagination'
import { ProductGrid } from '@/components/ProductGrid'
import { SearchCollections } from '@/components/SearchCollections'
import { SortSelect } from '@/components/SortSelect'
import { parsePage, parseSort } from '@/lib/catalog'
import { searchProducts } from '@/lib/queries'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** Search queries change per visitor, so search pages are kept out of search engines. */
export const metadata: Metadata = { title: 'Search', robots: { index: false } }

/** Longest search text we accept; anything longer is cut, to keep queries cheap. */
const MAX_QUERY_LENGTH = 100

/** Search results (/search?q=...), from the search box in the header. */
export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams
  // Repeated query parameters arrive as arrays. Use the first search term.
  const raw = Array.isArray(params.q) ? params.q[0] : params.q
  const q = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY_LENGTH).trimEnd()
  const sort = parseSort(params.sort)
  const page = parsePage(params.page)
  const filters: Record<string, string> = { q }
  if (params.sort === sort) filters.sort = sort

  // An empty search shows a prompt instead of listing every product.
  const result = q ? await searchProducts(q, { sort, page }) : null
  // A bookmarked page may disappear as the catalog changes. Don't report a false zero.
  if (page > 1 && result && !result.docs.length) {
    redirect(`/search?${new URLSearchParams(filters)}`)
  }

  return (
    <div className="container-page py-10 sm:py-14">
      <h1 className="mb-6 text-3xl sm:text-4xl">Search</h1>

      {/* The same GET form as the header box, pre-filled, for refining the search. */}
      <form
        method="get"
        action="/search"
        role="search"
        aria-label="Refine search"
        className="mb-6 flex max-w-xl gap-2"
      >
        {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
        <label htmlFor="search-page-input" className="sr-only">
          Search products
        </label>
        <input
          key={q}
          id="search-page-input"
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search products"
          maxLength={MAX_QUERY_LENGTH}
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2"
        />
        <button type="submit" className="btn">
          Search
        </button>
      </form>

      {!result && (
        <p className="text-muted">Type a product name, a material or a collection to search.</p>
      )}

      {result && (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted [overflow-wrap:anywhere]" aria-live="polite">
              {result.totalDocs} {result.totalDocs === 1 ? 'result' : 'results'} for{' '}
              <strong>“{q}”</strong>
            </p>
            {result.totalDocs > 1 && <SortSelect current={sort} query={q} />}
          </div>

          {result.docs.length > 0 ? (
            <>
              <ProductGrid products={result.docs} />
              <Pagination page={result.page ?? 1} totalPages={result.totalPages} params={filters} />
            </>
          ) : (
            <p className="text-muted">Try fewer words or check the spelling.</p>
          )}
        </>
      )}
      {!result?.docs.length && <SearchCollections />}
    </div>
  )
}
