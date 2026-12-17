/**
 * "Orders at a glance" panel at the top of the admin dashboard.
 *
 * A React Server Component that Payload renders before the dashboard's
 * collection cards (configured in payload.config.ts → admin.components
 * .beforeDashboard). It receives the Payload instance as a prop and queries
 * the database directly; no API calls from the browser.
 *
 * Each count links to the Orders list pre-filtered the same way, using the
 * list view's `?where[...]` URL syntax.
 *
 * Styling uses Payload's own CSS variables (--theme-elevation-*, --base...),
 * so the panel matches the admin in light and dark mode.
 */
import type { Payload, Where } from 'payload'
import type { CSSProperties } from 'react'

import { formatPrice } from '@/lib/money'
import { orderStatusInfo, paymentStatusInfo } from '@/lib/orders/status'

type Props = { payload: Payload }

/** Orders still needing something from the owner (i.e. not closed). */
const OPEN: Where = { status: { not_in: ['completed', 'cancelled', 'refunded'] } }

const TILES: { label: string; hint: string; where: Where; query: string }[] = [
  {
    label: 'New',
    hint: 'Placed, not yet confirmed',
    where: { status: { equals: 'pending' } },
    query: 'where[status][equals]=pending',
  },
  {
    label: 'Preparing or ready',
    hint: 'Being packed or waiting for handover',
    where: { status: { in: ['processing', 'ready'] } },
    query: 'where[status][in]=processing,ready',
  },
  {
    label: 'Shipped',
    hint: 'On the way; mark completed when delivered',
    where: { status: { equals: 'shipped' } },
    query: 'where[status][equals]=shipped',
  },
  {
    label: 'Unpaid',
    hint: 'Open orders not marked as paid',
    where: { and: [OPEN, { paymentStatus: { equals: 'unpaid' } }] },
    query:
      'where[and][0][paymentStatus][equals]=unpaid&where[and][1][status][not_in]=completed,cancelled,refunded',
  },
]

const card: CSSProperties = {
  border: '1px solid var(--theme-elevation-150)',
  borderRadius: 'var(--style-radius-m, 6px)',
  background: 'var(--theme-elevation-0)',
  padding: 'calc(var(--base) * 0.8)',
  textDecoration: 'none',
  color: 'var(--theme-text)',
}

export async function OrdersOverview({ payload }: Props) {
  const adminRoute = payload.config.routes.admin
  const ordersUrl = `${adminRoute}/collections/orders`

  const [counts, recent] = await Promise.all([
    Promise.all(TILES.map((tile) => payload.count({ collection: 'orders', where: tile.where }))),
    payload.find({
      collection: 'orders',
      sort: '-createdAt',
      limit: 5,
      depth: 0,
      pagination: false,
      select: {
        orderNumber: true,
        customerName: true,
        status: true,
        paymentStatus: true,
        amount: true,
        createdAt: true,
      },
    }),
  ])

  return (
    <section style={{ marginBottom: 'calc(var(--base) * 2)' }} aria-labelledby="orders-overview">
      <h2 id="orders-overview" style={{ marginBottom: 'calc(var(--base) * 0.6)' }}>
        Orders at a glance
      </h2>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: 'calc(var(--base) * 0.6)',
          marginBottom: 'var(--base)',
        }}
      >
        {TILES.map((tile, i) => (
          <a key={tile.label} href={`${ordersUrl}?${tile.query}`} style={card}>
            <div style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.1 }}>
              {counts[i]?.totalDocs ?? 0}
            </div>
            <div style={{ fontWeight: 600 }}>{tile.label}</div>
            <div style={{ fontSize: 12, color: 'var(--theme-elevation-500)' }}>{tile.hint}</div>
          </a>
        ))}
      </div>

      <div style={{ ...card, padding: 0 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            padding: 'calc(var(--base) * 0.6) calc(var(--base) * 0.8)',
            borderBottom: '1px solid var(--theme-elevation-150)',
          }}
        >
          <strong>Latest orders</strong>
          <a href={ordersUrl}>All orders →</a>
        </div>
        {recent.docs.length === 0 ? (
          <p style={{ padding: 'calc(var(--base) * 0.8)', margin: 0 }}>
            No orders yet. They appear here as soon as someone checks out.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {recent.docs.map((order) => (
                <tr key={order.id} style={{ borderTop: '1px solid var(--theme-elevation-100)' }}>
                  <td style={{ padding: '8px 16px' }}>
                    <a href={`${ordersUrl}/${order.id}`}>#{order.orderNumber}</a>
                  </td>
                  <td style={{ padding: '8px 16px' }}>{order.customerName}</td>
                  <td style={{ padding: '8px 16px' }}>{orderStatusInfo(order.status).label}</td>
                  <td style={{ padding: '8px 16px' }}>
                    {paymentStatusInfo(order.paymentStatus).label}
                  </td>
                  <td style={{ padding: '8px 16px', textAlign: 'right' }}>
                    {formatPrice(order.amount)}
                  </td>
                  <td
                    style={{
                      padding: '8px 16px',
                      textAlign: 'right',
                      color: 'var(--theme-elevation-500)',
                    }}
                  >
                    {new Intl.DateTimeFormat('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'America/Los_Angeles',
                    }).format(new Date(order.createdAt))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
