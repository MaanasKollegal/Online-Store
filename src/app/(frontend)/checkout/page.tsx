import { randomUUID } from 'node:crypto'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { CheckoutForm } from '@/components/checkout/CheckoutForm'
import { toCheckoutDeliveryOption, type CheckoutSummaryLine } from '@/components/checkout/shared'
import { getPricedCart } from '@/lib/cart/server'
import { asMedia, mediaUrl } from '@/lib/media'
import { availablePaymentMethods } from '@/lib/payments/options'
import { cardPaymentsAvailable } from '@/lib/payments/stripe/config'
import { getActiveDeliveryMethods, getCheckoutSettings } from '@/lib/queries'

export const metadata: Metadata = {
  title: 'Checkout',
  // A personal page: nothing for search engines to index.
  robots: { index: false, follow: false },
}

/**
 * The checkout page (/checkout), a Server Component.
 *
 * It prepares everything the form needs on the server, then hands plain data
 * to the interactive <CheckoutForm> (a Client Component):
 *
 *   - the bag, priced from the database (never from the browser);
 *   - the active delivery options, reduced to the fields the browser needs
 *     for the live rules (pickup instructions stay on the server until the
 *     order is placed);
 *   - the ways to pay (Checkout settings, and card only if Stripe keys are
 *     set up) and the pay-after-ordering instructions;
 *   - a fresh random `checkoutId`, so pressing "Place order" twice returns
 *     the same order instead of creating two (see placeOrder.ts).
 *
 * If the bag is empty or something in it changed (sold out, fewer left...),
 * the shopper is sent back to the bag page, which explains what changed.
 */
export default async function CheckoutPage() {
  const [cart, methods, settings] = await Promise.all([
    getPricedCart(),
    getActiveDeliveryMethods(),
    getCheckoutSettings(),
  ])

  if (cart.isEmpty || cart.hasIssues) redirect('/cart')

  if (settings.acceptingOrders === false) {
    return (
      <div className="container-page max-w-xl py-20 text-center">
        <h1 className="mb-3 text-3xl">Checkout</h1>
        <p className="mb-6 text-muted">
          {settings.pausedMessage || 'We are not taking new orders right now.'}
        </p>
        <Link className="btn btn-outline" href="/cart">
          Back to your bag
        </Link>
      </div>
    )
  }

  // Plain, serialisable rows for the summary column (Client Components can
  // only receive JSON-like props, not full Payload documents with functions).
  const lines: CheckoutSummaryLine[] = cart.lines.map((line) => {
    const image = asMedia(line.product?.gallery?.[0]?.image)
    return {
      productId: line.productId,
      title: line.product?.title ?? 'Item',
      slug: line.product?.slug ?? null,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      image: image ? { url: mediaUrl(image, 'thumbnail'), alt: image.alt ?? '' } : null,
    }
  })

  return (
    <div className="container-page py-8 sm:py-12">
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
        <Link href="/cart">Bag</Link> <span aria-hidden="true">/</span> <span>Checkout</span>
      </nav>
      <h1 className="mb-8 text-3xl sm:text-4xl">Checkout</h1>

      <CheckoutForm
        checkoutId={randomUUID()}
        subtotal={cart.subtotal}
        lines={lines}
        deliveryOptions={methods.map(toCheckoutDeliveryOption)}
        paymentInstructions={settings.paymentInstructions ?? ''}
        paymentMethods={availablePaymentMethods(settings.paymentOptions, cardPaymentsAvailable())}
      />
    </div>
  )
}
