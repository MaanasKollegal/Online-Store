import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { JsonLd } from '@/components/JsonLd'
import { Pagination } from '@/components/Pagination'
import { ProductGrid } from '@/components/ProductGrid'
import { SortSelect } from '@/components/SortSelect'
import { parsePage, parseSort } from '@/lib/catalog'
import { asMedia } from '@/lib/media'
import { getCategoryBySlug, getProducts, getSiteSettings } from '@/lib/queries'
import { mediaShareImage, pageMetadata } from '@/lib/seo'
import { breadcrumbJsonLd } from '@/lib/structuredData'

/**
 * Next.js 16 passes route params and the query string as Promises: they must
 * be awaited. `[slug]` in the folder name becomes `params.slug`.
 */
type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ sort?: string; page?: string }>
}

/**
 * Title, description, canonical URL and link preview for a collection.
 *
 * Canonical URL: `?sort=` only reorders the same products, so every sort
 * order points Google at the unsorted URL (one page in the index, not four).
 * `?page=2` and beyond list *different* products, so each later page is its
 * own canonical URL (Google's advice for paginated lists); page 1 never
 * carries `?page=1`.
 */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const [category, settings] = await Promise.all([
    getCategoryBySlug(slug), // cached: the page reuses this result
    getSiteSettings(),
  ])
  if (!category) return {}

  const page = parsePage(query.page)
  const basePath = `/shop/${category.slug}`
  const cover = mediaShareImage(asMedia(category.image))

  return pageMetadata(settings, {
    // "Clothing – Page 2" so later pages don't all share one title in results.
    title: page > 1 ? `${category.title} – Page ${page}` : category.title,
    description: category.tagline || category.description,
    path: page > 1 ? `${basePath}?page=${page}` : basePath,
    // The collection's cover photo, else the store-wide share image.
    images: cover ? [cover] : undefined,
  })
}

/**
 * One collection (e.g. /shop/sauces): its products, sortable and paginated.
 * Hidden collections 404 because getCategoryBySlug only returns visible ones.
 */
export default async function CollectionPage({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const category = await getCategoryBySlug(slug)
  if (!category) notFound()

  // Untrusted query-string values are parsed into known-safe values first.
  const sort = parseSort(query.sort)
  const page = parsePage(query.page)
  const result = await getProducts({ categoryId: category.id, sort, page })

  return (
    <div className="container-page py-10 sm:py-14">
      {/* Breadcrumb trail for Google, matching the visible one below (src/lib/structuredData.ts). */}
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: category.title, path: `/shop/${category.slug}` },
        ])}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted">
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>{category.title}</span>
      </nav>

      <header className="mb-8 max-w-2xl">
        <h1 className="mb-2 text-3xl sm:text-4xl">{category.title}</h1>
        {category.description && <p className="text-muted">{category.description}</p>}
      </header>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {result.totalDocs} {result.totalDocs === 1 ? 'product' : 'products'}
        </p>
        {result.totalDocs > 1 && <SortSelect current={sort} />}
      </div>

      {result.docs.length > 0 ? (
        <>
          <ProductGrid products={result.docs} />
          <Pagination
            page={result.page ?? 1}
            totalPages={result.totalPages}
            params={{ sort: query.sort }}
          />
        </>
      ) : (
        <p className="rounded-[10px] bg-surface p-8 text-center text-muted">
          {page > 1 ? (
            <>
              There’s nothing on this page.{' '}
              <Link href={`/shop/${category.slug}`}>Back to page 1</Link>
            </>
          ) : (
            'New products are coming soon. Check back shortly!'
          )}
        </p>
      )}
    </div>
  )
}
