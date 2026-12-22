import type { Product } from '@/payload-types'
import { isOnSale, sellingPrice, type PriceFields } from '@/lib/catalog'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/money'

type Props = {
  product: PriceFields & Pick<Product, 'compareAtPriceInUSD'>
  size?: 'md' | 'lg'
  className?: string
}

/** Price with the crossed-out original price when the product is on sale. */
export function Price({ product, size = 'md', className }: Props) {
  const price = sellingPrice(product)
  if (price === null) return null

  return (
    <p
      className={cn(
        'flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-semibold',
        size === 'lg' && 'text-2xl',
        className,
      )}
    >
      <span>{formatPrice(price)}</span>
      {isOnSale(product) && (
        <s className="font-normal text-muted">
          <span className="sr-only">Was </span>
          {formatPrice(product.compareAtPriceInUSD)}
        </s>
      )}
    </p>
  )
}
