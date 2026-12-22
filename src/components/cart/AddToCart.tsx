import Link from 'next/link'

import type { Product } from '@/payload-types'
import { readCart } from '@/lib/cart/server'
import { sellingPrice, type PriceFields } from '@/lib/catalog'
import { getCheckoutSettings } from '@/lib/queries'

import { AddToCartForm } from './AddToCartForm'

type Props = {
  product: PriceFields & Pick<Product, 'id' | 'inventory'>
  /** Passed in by the product page, which already works this out for its stock label. */
  soldOut: boolean
}

/**
 * The buying area of the product page (a Server Component).
 *
 * It decides which of three states to show, then hands the interactive part
 * to the client-side <AddToCartForm>:
 *
 *   1. sold out or no price      → a disabled button explaining why
 *   2. the bag already holds the  → a note with a link to the bag
 *      most one order may contain
 *   3. otherwise                  → quantity picker + "Add to bag"
 *
 * "Most one order may contain" = min(stock, "Most of one item per order" from
 * Checkout settings). Reading the bag cookie here lets the picker offer only
 * the quantities that can still be added.
 */
export async function AddToCart({ product, soldOut }: Props) {
  const unpriced = sellingPrice(product) === null
  if (soldOut || unpriced) {
    return (
      <button type="button" className="btn" disabled>
        {unpriced ? 'Unavailable' : 'Sold out'}
      </button>
    )
  }

  const [settings, lines] = await Promise.all([getCheckoutSettings(), readCart()])
  const maxPerOrder = Math.min(
    Math.max(0, product.inventory ?? 0),
    settings.maxQuantityPerItem ?? 10,
  )
  const inBag = lines.find((line) => line.productId === product.id)?.quantity ?? 0
  const maxAddable = Math.max(0, maxPerOrder - inBag)

  if (maxAddable === 0) {
    return (
      <p className="text-sm text-muted">
        You have {inBag} in your bag, the most available per order.{' '}
        <Link href="/cart" className="font-semibold text-ink underline">
          View bag
        </Link>
      </p>
    )
  }

  return <AddToCartForm productId={product.id} maxAddable={maxAddable} />
}
