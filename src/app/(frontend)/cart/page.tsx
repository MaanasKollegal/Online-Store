import type { Metadata } from 'next'
import Link from 'next/link'

import { CartLineItem } from '@/components/cart/CartLineItem'
import { PendingButton } from '@/components/cart/PendingButton'
import { getPricedCart } from '@/lib/cart/server'
import { formatPrice } from '@/lib/money'
import { getCheckoutSettings } from '@/lib/queries'

import { acceptCartChanges } from './actions'

export const metadata: Metadata = {
  title: 'Your bag',
  // A personal page: nothing for search engines to index.
  robots: { index: false, follow: false },
}

/**
 * The bag page (/cart).
 *
 * A Server Component: it reads the bag cookie and prices every line from the
 * database on each request (getPricedCart → src/lib/cart/pricing.ts), so the
 * names, prices and stock shown here are always current, whatever the cookie
 * says. Quantity and Remove controls are small forms posting to the Server
 * Actions in ./actions.ts; after each one Next.js re-renders this page.
 *
 * Checkout is only offered when the bag can be bought exactly as shown:
 * something in it, no lines that changed (sold out, fewer in stock...), and
 * the shop is taking orders (Checkout settings in the admin).
 */
export default async function CartPage() {
  const [cart, settings] = await Promise.all([getPricedCart(), getCheckoutSettings()])

  if (cart.lines.length === 0) {
    return (
      <div className="container-page max-w-xl py-20 text-center">
        <h1 className="mb-3 text-3xl">Your bag is empty</h1>
        <p className="mb-6 text-muted">Have a look around; there is plenty to like.</p>
        <Link className="btn" href="/">
          Continue shopping
        </Link>
      </div>
    )
  }

  const paused = settings.acceptingOrders === false
  // Why checkout is unavailable, if it is (first reason wins).
  const blockedReason = paused
    ? (settings.pausedMessage ?? 'We are not taking new orders right now.')
    : cart.hasIssues
      ? 'Please update your bag first: some items have changed.'
      : cart.isEmpty
        ? 'Nothing in your bag can be bought right now.'
        : null

  return (
    <div className="container-page py-8 sm:py-12">
      <h1 className="mb-6 text-3xl sm:text-4xl">Your bag</h1>

      {paused && (
        <p role="status" className="mb-6 rounded-[10px] border border-line bg-surface p-4">
          {settings.pausedMessage ?? 'We are not taking new orders right now.'}
        </p>
      )}

      {cart.hasIssues && (
        <div
          role="status"
          className="mb-6 flex flex-col gap-3 rounded-[10px] border border-warning/40 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>
            Some items in your bag have changed since you added them (sold out, fewer left, or no
            longer available).
          </p>
          {/* Applies every change at once: removes what can't be bought, lowers quantities. */}
          <form action={acceptCartChanges}>
            <PendingButton className="btn btn-outline shrink-0" pendingLabel="Updating…">
              Update my bag
            </PendingButton>
          </form>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_340px] lg:gap-12">
        <section aria-label="Items in your bag">
          <ul className="divide-y divide-line border-y border-line">
            {cart.lines.map((line) => (
              <CartLineItem key={line.productId} line={line} />
            ))}
          </ul>
          <p className="mt-4">
            <Link href="/" className="text-sm">
              ← Continue shopping
            </Link>
          </p>
        </section>

        <aside
          aria-labelledby="summary-heading"
          className="h-fit rounded-[10px] bg-surface p-6 shadow-card lg:sticky lg:top-6"
        >
          <h2 id="summary-heading" className="mb-4 text-xl">
            Summary
          </h2>
          <dl className="flex items-baseline justify-between">
            <dt>
              Subtotal{' '}
              <span className="text-sm text-muted">
                ({cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'})
              </span>
            </dt>
            <dd className="text-lg font-semibold" data-testid="cart-subtotal">
              {formatPrice(cart.subtotal)}
            </dd>
          </dl>
          <p className="mt-2 text-sm text-muted">Delivery is calculated at checkout.</p>

          <div className="mt-6">
            {blockedReason ? (
              <>
                {/*
                  Not a link while checkout is unavailable, so it can't be
                  followed; the reason is announced with it.
                */}
                <span
                  role="link"
                  aria-disabled="true"
                  aria-describedby="checkout-blocked"
                  className="btn w-full cursor-not-allowed opacity-55"
                >
                  Checkout
                </span>
                <p id="checkout-blocked" className="mt-2 text-sm text-muted">
                  {blockedReason}
                </p>
              </>
            ) : (
              <Link href="/checkout" className="btn w-full">
                Checkout
              </Link>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
