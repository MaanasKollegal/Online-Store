import type { Metadata } from 'next'
import Link from 'next/link'

import { Pagination } from '@/components/Pagination'
import { ProductGrid } from '@/components/ProductGrid'
import { SortSelect } from '@/components/SortSelect'
import { parsePage, parseSort } from '@/lib/catalog'
import { getSiteSettings, searchProducts } from '@/lib/queries'
import { pageMetadata } from '@/lib/seo'

type Props = { searchParams: Promise<{ q?: string; sort?: string; page?: string }> }

/**
 * Search results change per visitor and per query, so they are kept out of
 * search engines: `noIndex` adds "noindex, follow" (don't list this page, but
 * do follow its product links). robots.txt also asks crawlers to skip /search.
 *
 * The canonical URL is plain /search whatever the query, so a results link
 * shared on WhatsApp still gets the store's normal preview.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return pageMetadata(settings, { title: 'Search', path: '/search', noIndex: true })
}

/** Longest search text we accept; anything longer is cut, to keep queries cheap. */
const MAX_QUERY_LENGTH = 100

/** Search results (/search?q=...), from the search box in the header. */
export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams
  const q = (params.q ?? '').trim().slice(0, MAX_QUERY_LENGTH)
  const sort = parseSort(params.sort)
  const page = parsePage(params.page)

  // An empty search shows a prompt instead of listing every product.
  const result = q ? await searchProducts(q, { sort, page }) : null

  return (
    <div className="container-page py-10 sm:py-14">
      <h1 className="mb-6 text-3xl sm:text-4xl">Search</h1>

      {/* The same GET form as the header box, pre-filled, for refining the search. */}
      <form method="get" action="/search" role="search" className="mb-8 flex max-w-xl gap-2">
        <label htmlFor="search-page-input" className="sr-only">
          Search products
        </label>
        <input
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
            <p className="text-sm text-muted" aria-live="polite">
              {result.totalDocs} {result.totalDocs === 1 ? 'result' : 'results'} for{' '}
              <strong>“{q}”</strong>
            </p>
            {result.totalDocs > 1 && <SortSelect current={sort} query={q} />}
          </div>

          {result.docs.length > 0 ? (
            <>
              <ProductGrid products={result.docs} />
              <Pagination
                page={result.page ?? 1}
                totalPages={result.totalPages}
                params={{ q, sort: params.sort }}
              />
            </>
          ) : (
            <p className="rounded-[10px] bg-surface p-8 text-center text-muted">
              Nothing matched. Try a shorter word, or <Link href="/">browse the collections</Link>.
            </p>
          )}
        </>
      )}
    </div>
  )
}
