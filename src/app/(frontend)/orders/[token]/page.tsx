import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'

import type { Order } from '@/payload-types'
import { cn } from '@/lib/cn'
import { deliveryTypeLabel, needsAddress } from '@/lib/delivery'
import { asMedia, mediaUrl } from '@/lib/media'
import { formatPrice } from '@/lib/money'
import { orderStatusInfo, paymentStatusInfo } from '@/lib/orders/status'
import { stripeStatus } from '@/lib/payments/stripe/config'
import { CHECKOUT_SESSION_MINUTES } from '@/lib/payments/stripe/session'
import { confirmReturnFromStripe } from '@/lib/payments/stripe/fulfill'
import { getCheckoutSettings, getOrderByToken, getPayloadClient } from '@/lib/queries'
import { formatUSPhone, stateName } from '@/lib/us'

import { payNow } from './actions'

type Props = {
  params: Promise<{ token: string }>
  /**
   * placed=1      just ordered (thank-you header)
   * session_id    back from Stripe after paying (cs_test_...)
   * payment=...   "cancelled" (Back on Stripe's page) or "failed" (Stripe
   *               couldn't be reached when opening the payment page)
   */
  searchParams: Promise<{ placed?: string; session_id?: string; payment?: string }>
}

/**
 * Order pages are private: keep them out of search engines, and send no
 * Referer header when the customer clicks a link away from the page (e.g. a
 * carrier's tracking link), so the secret URL never leaks to another site.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const order = await getOrderByToken(token)
  return {
    title: order ? `Order #${order.orderNumber}` : 'Order not found',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  }
}

/**
 * The customer's order page (/orders/<token>).
 *
 * Guests have no account, so the long random token in the URL is what proves
 * this is their order (see src/lib/orders/token.ts). Wrong or malformed
 * tokens get the normal 404 page, so the page never confirms whether an order
 * exists.
 *
 * Shown right after checkout (with `?placed=1` for the thank-you header) and
 * whenever the customer comes back to check on it: everything is read fresh
 * on each visit, so status, payment and tracking updates made in the admin
 * appear here immediately.
 *
 * Only customer-facing fields are shown: never private notes or the admin's
 * change history.
 */
export default async function OrderPage({ params, searchParams }: Props) {
  const [{ token }, query] = await Promise.all([params, searchParams])
  const [found, settings] = await Promise.all([getOrderByToken(token), getCheckoutSettings()])
  if (!found) notFound()
  let order: Order = found

  // Back from Stripe with ?session_id=: confirm the payment now rather than
  // wait for the webhook (fulfill.ts checks the session belongs to this order).
  const sessionId = typeof query.session_id === 'string' ? query.session_id : null
  if (sessionId && order.paymentMethod === 'stripe' && order.paymentStatus === 'unpaid') {
    const payload = await getPayloadClient()
    const outcome = await confirmReturnFromStripe(payload, order, sessionId).catch((error) => {
      payload.logger.error({ err: error, msg: `Could not confirm Stripe session ${sessionId}` })
      return null
    })
    // The webhook may have finished between our first read and Stripe's reply.
    if (outcome === 'paid' || outcome === 'already_paid')
      order = (await readOrderAgain(token)) ?? order
  }

  const status = orderStatusInfo(order.status)
  const payment = paymentStatusInfo(order.paymentStatus)
  const justPlaced = query.placed === '1' || Boolean(sessionId)
  const open = order.status !== 'cancelled' && order.status !== 'refunded'
  const unpaid = order.paymentStatus === 'unpaid'
  const showPaymentInstructions = unpaid && order.paymentMethod === 'manual' && open
  const awaitingCard = unpaid && order.paymentMethod === 'stripe' && open
  // Unpaid card orders are cancelled when Stripe reports the payment page
  // expired, which only reaches us through the webhook. Without the webhook
  // secret, don't promise that.
  const stripe = stripeStatus()
  const autoCancels = stripe.ready && stripe.webhookSecret
  const paymentNotice: string | null = !awaitingCard
    ? null
    : query.payment === 'failed'
      ? "We couldn't open the card payment page just now. Your order is saved: try again below."
      : query.payment === 'cancelled'
        ? "Your payment wasn't completed. Your order is saved and your items are held for now: pay below to finish."
        : sessionId
          ? "We're confirming your payment with Stripe. Refresh this page in a moment."
          : null
  const placedOn = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Los_Angeles',
  }).format(new Date(order.createdAt))

  return (
    <div className="container-page max-w-4xl py-8 sm:py-12">
      {/* ---- Header ---- */}
      <header className="mb-8">
        {justPlaced ? (
          <>
            <p className="eyebrow">Thank you!</p>
            <h1 className="mb-2 text-3xl sm:text-4xl">Your order is placed</h1>
            <p className="text-lg text-muted">
              Order <strong className="text-ink">#{order.orderNumber}</strong>. We&apos;ll be in
              touch at {order.customerEmail}
              {order.customerPhone ? ` or ${formatUSPhone(order.customerPhone)}` : ''}.
            </p>
          </>
        ) : (
          <>
            <p className="eyebrow">Order status</p>
            <h1 className="mb-2 text-3xl sm:text-4xl">Order #{order.orderNumber}</h1>
            <p className="text-muted">Placed {placedOn} (Pacific time)</p>
          </>
        )}
      </header>

      {paymentNotice && (
        <p
          role="status"
          className="mb-6 rounded-[10px] border border-accent/40 bg-accent/10 p-4 text-sm font-medium"
        >
          {paymentNotice}
        </p>
      )}

      {/* ---- Status and payment ---- */}
      <section
        aria-label="Order status"
        className="mb-8 grid gap-4 rounded-[10px] bg-surface p-5 shadow-card sm:grid-cols-2"
      >
        <div>
          <p className="text-sm text-muted">Status</p>
          <p className="mt-1">
            <StatusBadge tone={statusTone(order.status)}>{status.customerLabel}</StatusBadge>
          </p>
          <p className="mt-2 text-sm">{status.customerText}</p>
          {order.trackingNumber && (
            <p className="mt-2 text-sm">
              Tracking number: <span className="font-semibold">{order.trackingNumber}</span>
              {order.trackingUrl && (
                <>
                  {' · '}
                  <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer">
                    Track your parcel
                  </a>
                </>
              )}
            </p>
          )}
        </div>
        <div>
          <p className="text-sm text-muted">Payment</p>
          <p className="mt-1">
            <StatusBadge tone={order.paymentStatus === 'paid' ? 'good' : 'neutral'}>
              {payment.customerLabel}
            </StatusBadge>
          </p>
          {showPaymentInstructions && (
            <p className="mt-2 text-sm">{settings.paymentInstructions}</p>
          )}
          {order.paymentMethod === 'stripe' && order.paymentStatus === 'paid' && (
            <p className="mt-2 text-sm">Paid by card through Stripe. Thank you!</p>
          )}
          {awaitingCard && (
            <form action={payNow} className="mt-3">
              <input type="hidden" name="token" value={token} />
              <p className="mb-3 text-sm">
                We haven&apos;t confirmed your payment yet.
                {autoCancels &&
                  ` If you don't pay within about ${CHECKOUT_SESSION_MINUTES} minutes of opening the payment page, the order is cancelled automatically.`}
              </p>
              <button type="submit" className="btn">
                Pay {formatPrice(order.amount)} now
              </button>
            </form>
          )}
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ---- Items and totals ---- */}
        <section aria-labelledby="items-heading">
          <h2 id="items-heading" className="mb-3 text-xl">
            Items
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {(order.items ?? []).map((item) => (
              <OrderItemRow key={item.id ?? item.title} item={item} />
            ))}
          </ul>
          <dl className="mt-4 space-y-2">
            <TotalRow label="Subtotal" value={formatPrice(order.subtotal)} />
            <TotalRow
              label={`Delivery (${order.delivery?.name ?? 'delivery'})`}
              value={order.deliveryFee ? formatPrice(order.deliveryFee) : 'Free'}
            />
            {order.tax ? <TotalRow label="Sales tax" value={formatPrice(order.tax)} /> : null}
            <TotalRow label="Total" value={formatPrice(order.amount)} strong />
          </dl>
        </section>

        {/* ---- Delivery and contact ---- */}
        <aside className="space-y-6">
          <section aria-labelledby="delivery-heading">
            <h2 id="delivery-heading" className="mb-2 text-xl">
              Delivery
            </h2>
            <p className="font-semibold">{order.delivery?.name}</p>
            <p className="text-sm text-muted">
              {[deliveryTypeLabel(order.delivery?.type), order.delivery?.estimate]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {needsAddress(order.delivery?.type) && order.shippingAddress?.addressLine1 ? (
              <Address address={order.shippingAddress} name={order.customerName} />
            ) : null}
            {order.delivery?.type === 'pickup' && order.delivery.pickupInstructions && (
              <div className="mt-3 rounded-md border border-line bg-surface p-3 text-sm">
                <p className="mb-1 font-semibold">Pickup details</p>
                <p className="whitespace-pre-line">{order.delivery.pickupInstructions}</p>
              </div>
            )}
          </section>

          <section aria-labelledby="contact-heading">
            <h2 id="contact-heading" className="mb-2 text-xl">
              Contact
            </h2>
            <p>{order.customerName}</p>
            <p className="text-sm break-all text-muted">{order.customerEmail}</p>
            {order.customerPhone && (
              <p className="text-sm text-muted">{formatUSPhone(order.customerPhone)}</p>
            )}
            {order.customerNote && (
              <p className="mt-2 text-sm">
                <span className="text-muted">Your note: </span>
                {order.customerNote}
              </p>
            )}
          </section>
        </aside>
      </div>

      {/* ---- Keep this link ---- */}
      <p className="mt-10 rounded-[10px] border border-line bg-surface p-4 text-sm">
        <strong>Bookmark this page</strong> to check on your order later: its address is private to
        you, and anyone with the link can see this order. Questions? Reply to our message or contact
        us with order number #{order.orderNumber}.
      </p>

      <p className="mt-6">
        <Link href="/" className="btn btn-outline">
          Continue shopping
        </Link>
      </p>
    </div>
  )
}

/** The order straight from the database (getOrderByToken is cached per request). */
async function readOrderAgain(token: string): Promise<Order | null> {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'orders',
    where: { accessToken: { equals: token } },
    depth: 2,
    limit: 1,
    pagination: false,
  })
  return docs[0] ?? null
}

// -----------------------------------------------------------------------------
// Pieces
// -----------------------------------------------------------------------------

type Tone = 'good' | 'neutral' | 'bad'

/** Completed/shipped/ready read as good news; cancelled/refunded as bad; the rest neutral. */
const statusTone = (status: Order['status']): Tone =>
  status === 'completed' || status === 'shipped' || status === 'ready'
    ? 'good'
    : status === 'cancelled' || status === 'refunded'
      ? 'bad'
      : 'neutral'

function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-block rounded-full px-3 py-1 text-sm font-semibold',
        tone === 'good' && 'bg-success/10 text-success',
        tone === 'neutral' && 'bg-accent/10 text-accent',
        tone === 'bad' && 'bg-danger/10 text-danger',
      )}
    >
      {children}
    </span>
  )
}

type OrderItem = NonNullable<Order['items']>[number]

/**
 * One line of the order. Name and prices come from the order's own snapshot
 * (what the customer paid), so later product edits don't change them; the
 * photo and link are shown only if the product still exists in the shop.
 */
function OrderItemRow({ item }: { item: OrderItem }) {
  const product = typeof item.product === 'object' ? item.product : null
  const image = asMedia(product?.gallery?.[0]?.image)
  const published = product?._status === 'published'
  return (
    <li className="flex gap-4 py-4">
      <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-placeholder">
        {image && (
          <Image
            src={mediaUrl(image, 'thumbnail')}
            alt=""
            fill
            sizes="64px"
            className="object-cover"
          />
        )}
      </div>
      <div className="flex flex-1 flex-wrap justify-between gap-2">
        <div>
          <p className="font-medium">
            {published && product?.slug ? (
              <Link href={`/products/${product.slug}`} className="no-underline">
                {item.title}
              </Link>
            ) : (
              item.title
            )}
          </p>
          <p className="text-sm text-muted">
            {item.quantity} × {formatPrice(item.unitPrice)}
          </p>
        </div>
        <p className="font-medium">{formatPrice(item.lineTotal)}</p>
      </div>
    </li>
  )
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        'flex justify-between',
        strong && 'border-t border-line pt-3 text-lg font-semibold',
      )}
    >
      <dt className={strong ? undefined : 'text-muted'}>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function Address({
  address,
  name,
}: {
  address: NonNullable<Order['shippingAddress']>
  name: string
}) {
  return (
    <address className="mt-3 text-sm not-italic">
      {name}
      <br />
      {address.addressLine1}
      {address.addressLine2 && (
        <>
          <br />
          {address.addressLine2}
        </>
      )}
      <br />
      {address.city}, {address.state} {address.postalCode}
      <span className="sr-only"> ({stateName(address.state)})</span>
      <br />
      United States
    </address>
  )
}
