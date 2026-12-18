import Link from 'next/link'

import { getVisibleCategories } from '@/lib/queries'

/** Give shoppers a direct way to browse when a search is empty. */
export async function SearchCollections() {
  const categories = await getVisibleCategories()
  if (!categories.length) return null

  return (
    <nav aria-labelledby="browse-collections" className="mt-8">
      <h2 id="browse-collections" className="mb-3 text-xl">
        Shop by collection
      </h2>
      <div className="flex flex-wrap gap-2">
        {categories.map((category) => (
          <Link
            key={category.id}
            href={`/shop/${category.slug}`}
            className="btn btn-outline min-h-11 px-4 py-2 text-sm [overflow-wrap:anywhere]"
          >
            {category.title}
          </Link>
        ))}
      </div>
    </nav>
  )
}
