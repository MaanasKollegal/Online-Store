import type { Product } from '@/payload-types'
import { sellingPrice, stockStatus, type PriceFields } from '@/lib/catalog'
import { cn } from '@/lib/cn'

/** "In stock" / "Only 2 left" / "Sold out", colour-coded. */
export function StockStatus({ product }: { product: PriceFields & Pick<Product, 'inventory'> }) {
  if (sellingPrice(product) === null) return null
  const status = stockStatus(product)
  const label = {
    in: 'In stock',
    low: `Only ${product.inventory} left`,
    out: 'Sold out',
  }[status]

  return (
    <p
      className={cn(
        'text-sm font-semibold',
        status === 'in' && 'text-success',
        status === 'low' && 'text-warning',
        status === 'out' && 'text-danger',
      )}
    >
      {label}
    </p>
  )
}
