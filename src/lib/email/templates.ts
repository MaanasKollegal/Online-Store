/**
 * The order emails: subject, HTML and plain-text body for each kind.
 *
 * Pure functions (no database, no sending) so they are easy to test and to
 * preview. Everything shown comes from the order's own snapshots (item names
 * and prices at the time of ordering), never from the live products.
 *
 * The HTML is deliberately plain: one column, inline styles, system fonts and
 * no images, which is what renders reliably across Gmail, Outlook and phone
 * mail apps. Every value that came from a person (names, notes, addresses,
 * the admin's instructions) is HTML-escaped.
 */
import type { Order } from '@/payload-types'
import { needsAddress } from '@/lib/delivery'
import { formatPrice } from '@/lib/money'
import { formatUSPhone } from '@/lib/us'

/** Customer emails, plus `new_order` for the owner. */
export const ORDER_EMAIL_KINDS = [
  { value: 'confirmation', label: 'Order confirmation' },
  { value: 'payment', label: 'Payment received' },
  { value: 'ready', label: 'Ready for pickup / drop-off' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'new_order', label: 'New-order alert (to you)' },
] as const

export type OrderEmailKind = (typeof ORDER_EMAIL_KINDS)[number]['value']

export type StoreInfo = {
  name: string
  /** Where customer replies go (Site settings → Contact email). */
  contactEmail?: string | null
  /** Site settings → Accent colour, used for the button and headings. */
  accentColor?: string | null
}

export type EmailContext = {
  order: Order
  store: StoreInfo
  /** The customer's private order page. */
  orderUrl: string
  /** The order in the admin (owner emails only). */
  adminUrl: string
  /** Checkout settings → Pay-after-ordering instructions. */
  paymentInstructions?: string | null
}

export type RenderedEmail = { subject: string; html: string; text: string }

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** Only #rgb / #rrggbb colours reach the HTML; anything else falls back. */
const safeColor = (value: string | null | undefined): string =>
  value && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value) ? value : '#8b4a3c'

const firstName = (order: Order): string => order.customerName.trim().split(/\s+/)[0] || 'there'

const money = (cents: number | null | undefined): string => formatPrice(cents ?? 0)

/** Address lines, or null for pickup. */
const addressLines = (order: Order): string[] | null => {
  if (!needsAddress(order.delivery?.type)) return null
  const a = order.shippingAddress
  if (!a?.addressLine1) return null
  return [
    [a.firstName, a.lastName].filter(Boolean).join(' '),
    a.addressLine1,
    a.addressLine2,
    `${a.city ?? ''}, ${a.state ?? ''} ${a.postalCode ?? ''}`.trim(),
  ].filter((line): line is string => Boolean(line && line.trim()))
}

type Block = { html: string; text: string }

const paragraph = (text: string): Block => ({
  html: `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`,
  text,
})

/** Items, delivery and total as a small table. */
const summary = (order: Order): Block => {
  const rows = (order.items ?? []).map((item) => ({
    label: `${item.quantity} × ${item.title ?? 'Item'}`,
    amount: money(item.lineTotal ?? (item.unitPrice ?? 0) * item.quantity),
  }))
  rows.push({
    label: `Delivery (${order.delivery?.name ?? 'delivery'})`,
    amount: money(order.deliveryFee),
  })
  if (order.tax) rows.push({ label: 'Sales tax', amount: money(order.tax) })

  const cell = 'padding:6px 0;border-bottom:1px solid #eee'
  const html =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">` +
    rows
      .map(
        (row) =>
          `<tr><td style="${cell}">${escapeHtml(row.label)}</td><td align="right" style="${cell};white-space:nowrap">${row.amount}</td></tr>`,
      )
      .join('') +
    `<tr><td style="padding:10px 0;font-weight:bold">Total</td><td align="right" style="padding:10px 0;font-weight:bold">${money(order.amount)}</td></tr>` +
    `</table>`
  const text = [
    ...rows.map((row) => `${row.label}: ${row.amount}`),
    `Total: ${money(order.amount)}`,
  ].join('\n')
  return { html, text }
}

const deliveryBlock = (order: Order): Block => {
  const lines = addressLines(order)
  const name = order.delivery?.name ?? 'Delivery'
  const parts = [name, ...(order.delivery?.estimate ? [order.delivery.estimate] : [])]
  if (lines) parts.push(...lines)
  else if (order.delivery?.pickupInstructions) parts.push(order.delivery.pickupInstructions)
  return {
    html: `<p style="margin:0 0 16px"><strong>${escapeHtml(parts[0])}</strong><br>${parts
      .slice(1)
      .map(escapeHtml)
      .join('<br>')}</p>`,
    text: parts.join('\n'),
  }
}

const button = (label: string, url: string, color: string): Block => ({
  html: `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:${color};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;display:inline-block;font-weight:bold">${escapeHtml(label)}</a></p>`,
  text: `${label}: ${url}`,
})

const heading = (text: string, color: string): Block => ({
  html: `<h1 style="font-size:22px;margin:0 0 16px;color:${color}">${escapeHtml(text)}</h1>`,
  text: text.toUpperCase(),
})

const subheading = (text: string): Block => ({
  html: `<h2 style="font-size:16px;margin:24px 0 8px">${escapeHtml(text)}</h2>`,
  text: `\n${text}`,
})

function layout(
  ctx: EmailContext,
  subject: string,
  blocks: Block[],
  forOwner = false,
): RenderedEmail {
  const store = ctx.store
  const footerText = forOwner
    ? `Sent by your store's order system.`
    : `${store.name}${store.contactEmail ? ` · Questions? Reply to this email or write to ${store.contactEmail}.` : ''}`
  const html =
    `<!doctype html><html><body style="margin:0;padding:0;background:#f7f4f0">` +
    `<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">` +
    `<p style="margin:0 0 24px;font-size:18px;font-weight:bold">${escapeHtml(store.name)}</p>` +
    `<div style="background:#ffffff;border-radius:12px;padding:24px">${blocks.map((b) => b.html).join('')}</div>` +
    `<p style="margin:16px 0 0;font-size:12px;color:#777">${escapeHtml(footerText)}</p>` +
    `</div></body></html>`
  const text = [store.name, '', ...blocks.map((b) => b.text), '', '--', footerText].join('\n')
  return { subject, html, text }
}

// -----------------------------------------------------------------------------
// The emails
// -----------------------------------------------------------------------------

export function renderOrderEmail(kind: OrderEmailKind, ctx: EmailContext): RenderedEmail {
  const { order, store } = ctx
  const color = safeColor(store.accentColor)
  const n = `#${order.orderNumber}`
  const paid = order.paymentStatus === 'paid'
  const paidByCard = order.paymentMethod === 'stripe' && paid
  const refunded = order.paymentStatus === 'refunded'
  const viewOrder = button('View your order', ctx.orderUrl, color)

  switch (kind) {
    case 'confirmation': {
      const payment: Block[] = refunded
        ? [paragraph('Our records show that your payment was refunded.')]
        : paid
          ? [
              paragraph(
                `${paidByCard ? 'Paid by card' : 'Payment received'}: ${money(order.amount)}. Thank you!`,
              ),
            ]
          : [
              paragraph(`Total to pay: ${money(order.amount)}. Nothing has been charged yet.`),
              ...(ctx.paymentInstructions ? [paragraph(ctx.paymentInstructions)] : []),
            ]
      return layout(ctx, `Order ${n} ${paidByCard ? 'confirmed' : 'received'} · ${store.name}`, [
        heading(`Thanks for your order, ${firstName(order)}!`, color),
        paragraph(
          `We've received order ${n} and will let you know when it's ${
            order.delivery?.type === 'pickup' ? 'ready to pick up' : 'on its way'
          }.`,
        ),
        subheading('Your order'),
        summary(order),
        subheading(order.delivery?.type === 'pickup' ? 'Pickup' : 'Delivery'),
        deliveryBlock(order),
        subheading('Payment'),
        ...payment,
        viewOrder,
        paragraph('Keep this email: the button above is your private link to check on your order.'),
      ])
    }

    case 'payment':
      return layout(ctx, `Payment received for order ${n} · ${store.name}`, [
        heading('Payment received', color),
        paragraph(
          `Hi ${firstName(order)}, we've received your payment of ${money(order.amount)} for order ${n}. We'll let you know when it's ${
            order.delivery?.type === 'pickup' ? 'ready to pick up' : 'on its way'
          }.`,
        ),
        viewOrder,
      ])

    case 'ready': {
      const pickup = order.delivery?.type === 'pickup'
      return layout(ctx, `Order ${n} is ready${pickup ? ' for pickup' : ''} · ${store.name}`, [
        heading(pickup ? 'Ready for pickup' : 'Ready for drop-off', color),
        paragraph(
          pickup
            ? `Hi ${firstName(order)}, order ${n} is ready to pick up.`
            : `Hi ${firstName(order)}, order ${n} is packed and ready. We'll be in touch to arrange the drop-off.`,
        ),
        ...(pickup ? [deliveryBlock(order)] : []),
        ...(order.paymentStatus === 'unpaid'
          ? [paragraph(`Still to pay: ${money(order.amount)}.`)]
          : []),
        viewOrder,
      ])
    }

    case 'shipped': {
      const tracking: Block[] = order.trackingNumber
        ? [
            paragraph(`Tracking number: ${order.trackingNumber}`),
            ...(order.trackingUrl && /^https:\/\//.test(order.trackingUrl)
              ? [button('Track your parcel', order.trackingUrl, color)]
              : []),
          ]
        : []
      return layout(ctx, `Order ${n} has shipped · ${store.name}`, [
        heading('Your order is on its way', color),
        paragraph(`Hi ${firstName(order)}, order ${n} has shipped.`),
        ...tracking,
        subheading('Shipping to'),
        deliveryBlock(order),
        ...(tracking.length ? [] : [viewOrder]),
      ])
    }

    case 'cancelled':
      return layout(ctx, `Order ${n} was cancelled · ${store.name}`, [
        heading('Order cancelled', color),
        paragraph(`Hi ${firstName(order)}, order ${n} has been cancelled.`),
        paragraph(
          refunded
            ? 'Our records show that your payment was refunded.'
            : paid
              ? 'We recorded your payment for this order.'
              : 'No payment is due for this order.',
        ),
        paragraph('If this is unexpected, just reply to this email.'),
      ])

    case 'new_order': {
      const contact = [
        order.customerName,
        order.customerEmail,
        ...(order.customerPhone ? [formatUSPhone(order.customerPhone)] : []),
      ]
      const payment = refunded
        ? 'Payment refunded.'
        : paidByCard
          ? 'Paid by card (Stripe).'
          : paid
            ? 'Payment received.'
            : 'Not paid yet: the customer will pay after ordering.'
      const where = addressLines(order)
      return layout(
        ctx,
        `New order ${n}: ${money(order.amount)}${paidByCard ? ', paid by card' : ''}`,
        [
          heading(`New order ${n}`, color),
          paragraph(payment),
          summary(order),
          subheading('Customer'),
          {
            html: `<p style="margin:0 0 16px">${contact.map(escapeHtml).join('<br>')}</p>`,
            text: contact.join('\n'),
          },
          subheading(order.delivery?.name ?? 'Delivery'),
          where
            ? {
                html: `<p style="margin:0 0 16px">${where.map(escapeHtml).join('<br>')}</p>`,
                text: where.join('\n'),
              }
            : paragraph('Pickup'),
          ...(order.customerNote
            ? [subheading('Note from the customer'), paragraph(order.customerNote)]
            : []),
          button('Open in the admin', ctx.adminUrl, color),
        ],
        true,
      )
    }
  }
}
