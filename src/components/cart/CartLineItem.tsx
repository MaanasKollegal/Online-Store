import Image from 'next/image'
import Link from 'next/link'

import { removeFromCart, updateCartQuantity } from '@/app/(frontend)/cart/actions'
import { ImagePlaceholder } from '@/components/ImagePlaceholder'
import { cartIssueMessage, type PricedLine } from '@/lib/cart/pricing'
import { asMedia, mediaUrl } from '@/lib/media'
import { formatPrice } from '@/lib/money'

import { PendingButton } from './PendingButton'

/**
 * One row of the bag page: photo, name, price, quantity − / + buttons,
 * "Remove" and the line total.
 *
 * Every control is a tiny <form> posting to a Server Action, so the bag works
 * without JavaScript. The − and + buttons are two submit buttons with the same
 * name (`quantity`) and different values: the browser sends only the value of
 * the button that was clicked.
 */
export function CartLineItem({ line }: { line: PricedLine }) {
  const { product } = line
  const message = cartIssueMessage(line)

  // Deleted, unpublished or hidden: we no longer know its name, price or photo.
  if (!product) {
    return (
      <li className="flex items-center justify-between gap-4 py-5">
        <p className="text-sm text-warning">{message}</p>
        <RemoveForm productId={line.productId} label="an unavailable item" />
      </li>
    )
  }

  const image = asMedia(product.gallery?.[0]?.image)
  const href = `/products/${product.slug}`
  // Sold out / no price: nothing to adjust, only Remove makes sense.
  const canChangeQuantity = line.maxQuantity > 0

  return (
    <li className="flex gap-4 py-5">
      <Link
        href={href}
        className="relative block h-24 w-20 shrink-0 overflow-hidden rounded-md bg-placeholder"
        tabIndex={-1} // the name link below is the keyboard target; skip the duplicate
        aria-hidden
      >
        {image ? (
          <Image
            src={mediaUrl(image, 'thumbnail')}
            alt=""
            fill
            sizes="80px"
            className="object-cover"
          />
        ) : (
          <ImagePlaceholder label={product.title} />
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-sans text-base font-medium [overflow-wrap:anywhere]">
            <Link href={href} className="no-underline">
              {product.title}
            </Link>
          </h2>
          {line.unitPrice > 0 && (
            <p className="text-sm text-muted">{formatPrice(line.unitPrice)} each</p>
          )}
          {message && <p className="mt-1 text-sm text-warning">{message}</p>}

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            {canChangeQuantity && (
              <form action={updateCartQuantity} className="flex items-center">
                <input type="hidden" name="productId" value={line.productId} />
                <span className="sr-only">Quantity of {product.title}:</span>
                <PendingButton
                  name="quantity"
                  value={line.quantity - 1}
                  disabled={line.quantity <= 1}
                  aria-label={`One fewer ${product.title}`}
                  className="grid size-11 place-items-center rounded-l-full border border-line bg-surface text-lg leading-none disabled:opacity-40"
                >
                  −
                </PendingButton>
                <span
                  className="grid h-11 min-w-9 place-items-center border-y border-line bg-surface px-2 text-sm font-semibold"
                  data-testid="line-quantity"
                >
                  {line.quantity}
                </span>
                <PendingButton
                  name="quantity"
                  value={line.quantity + 1}
                  disabled={line.quantity >= line.maxQuantity}
                  aria-label={`One more ${product.title}`}
                  className="grid size-11 place-items-center rounded-r-full border border-line bg-surface text-lg leading-none disabled:opacity-40"
                >
                  +
                </PendingButton>
              </form>
            )}
            <RemoveForm productId={line.productId} label={product.title} />
          </div>
        </div>

        <p className="font-semibold sm:text-right">
          {line.lineTotal > 0 ? formatPrice(line.lineTotal) : null}
        </p>
      </div>
    </li>
  )
}

function RemoveForm({ productId, label }: { productId: number; label: string }) {
  return (
    <form action={removeFromCart}>
      <input type="hidden" name="productId" value={productId} />
      <PendingButton
        aria-label={`Remove ${label} from your bag`}
        pendingLabel="Removing…"
        className="min-h-11 text-sm text-muted underline hover:text-danger"
      >
        Remove
      </PendingButton>
    </form>
  )
}
