import type { Product } from '@/payload-types'

import { ProductCard } from './ProductCard'

/** Responsive grid: 2 columns on phones, 3 on tablets, 4 on desktops. */
export function ProductGrid({ products }: { products: Product[] }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  )
}
