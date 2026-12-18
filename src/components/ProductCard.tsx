import Image from 'next/image'
import type { ReactNode } from 'react'
import Link from 'next/link'

import type { Product } from '@/payload-types'
import { isOnSale, sellingPrice, stockStatus } from '@/lib/catalog'
import { asMedia, mediaUrl } from '@/lib/media'

import { ImagePlaceholder } from './ImagePlaceholder'
import { Price } from './Price'

/**
 * One product tile in a grid (home, collection, search, "You may also like").
 * Expects the product fetched with depth ≥ 1 so `gallery[].image` is populated.
 */
export function ProductCard({ product }: { product: Product }) {
  const image = asMedia(product.gallery?.[0]?.image)
  const unpriced = sellingPrice(product) === null
  const soldOut = !unpriced && stockStatus(product) === 'out'

  return (
    <article className="group rounded-[10px] bg-surface shadow-card [overflow-wrap:anywhere]">
      <Link
        href={`/products/${product.slug}`}
        className="block h-full overflow-hidden rounded-[inherit] no-underline"
      >
        <div className="relative aspect-[4/5] overflow-hidden bg-placeholder">
          {image ? (
            <Image
              src={mediaUrl(image, 'card')}
              alt={image.alt}
              fill
              // Tells the browser how wide the image is at each breakpoint so it
              // downloads an appropriately sized file.
              sizes="(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw"
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <ImagePlaceholder label={product.title} />
          )}
          {soldOut ? (
            <Badge className="bg-ink">Sold out</Badge>
          ) : isOnSale(product) ? (
            <Badge className="bg-accent">Sale</Badge>
          ) : null}
        </div>
        <div className="px-3.5 pt-3 pb-4">
          <h3 className="mb-1 font-sans text-[0.98rem] font-medium">{product.title}</h3>
          {unpriced ? (
            <p className="text-sm font-semibold text-muted">Unavailable</p>
          ) : (
            <Price product={product} />
          )}
        </div>
      </Link>
    </article>
  )
}

function Badge({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span
      className={`absolute top-3 left-3 rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide text-white uppercase ${className}`}
    >
      {children}
    </span>
  )
}
