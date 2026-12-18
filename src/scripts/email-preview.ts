/**
 * Render every order email with sample data, to look at them in a browser:
 *
 *   npm run email:preview
 *
 * Writes email-previews/index.html (links to each email) plus one .html and
 * one .txt file per email. The folder is git-ignored. Nothing is sent and no
 * database is needed: this calls the same renderOrderEmail() the shop uses
 * (src/lib/email/templates.ts) with a made-up order.
 *
 * Real emails take the store name, contact email and accent colour from Site
 * settings, and the payment instructions from Checkout settings.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  type EmailContext,
  escapeHtml,
  ORDER_EMAIL_KINDS,
  type OrderEmailKind,
  renderOrderEmail,
} from '../lib/email/templates'
import type { Order } from '../payload-types'

const order = {
  id: 7,
  orderNumber: 1042,
  customerName: 'Ada Lovelace',
  customerEmail: 'ada@example.com',
  customerPhone: '4155550100',
  customerNote: 'Please leave it with the front desk.',
  status: 'pending',
  paymentStatus: 'unpaid',
  paymentMethod: 'manual',
  items: [
    { quantity: 2, title: 'Smoky Chili Crisp', unitPrice: 1400, lineTotal: 2800 },
    { quantity: 1, title: 'Linen Wrap Dress (M)', unitPrice: 6800, lineTotal: 6800 },
  ],
  subtotal: 9600,
  deliveryFee: 800,
  tax: 0,
  amount: 10400,
  delivery: { name: 'California shipping', type: 'shipping', estimate: '3–5 business days' },
  shippingAddress: {
    firstName: 'Ada',
    lastName: 'Lovelace',
    addressLine1: '1 Market St',
    addressLine2: 'Apt 4',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
  },
  trackingNumber: '9400 1000 0000 0000 0000 00',
  trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000',
  accessToken: 'sample-token',
} as unknown as Order

const base: Omit<EmailContext, 'order'> = {
  store: { name: 'Sample Store', contactEmail: 'hello@example.com', accentColor: '#8b4a3c' },
  orderUrl: 'http://localhost:3000/orders/sample-token',
  adminUrl: 'http://localhost:3000/admin/collections/orders/7',
  paymentInstructions:
    "After you order, we'll text or email you to arrange payment by Venmo, Zelle or cash on drop-off.",
}

/** Which version of the order each preview uses. */
const variants: { file: string; kind: OrderEmailKind; note: string; order: Partial<Order> }[] = [
  ...ORDER_EMAIL_KINDS.map(({ value }) => ({
    file: value,
    kind: value,
    note: 'pay after ordering, shipped',
    order: {},
  })),
  {
    file: 'confirmation-card',
    kind: 'confirmation',
    note: 'paid by card',
    order: { paymentMethod: 'stripe', paymentStatus: 'paid' },
  },
  {
    file: 'new_order-card',
    kind: 'new_order',
    note: 'paid by card',
    order: { paymentMethod: 'stripe', paymentStatus: 'paid' },
  },
  {
    file: 'cancelled-paid',
    kind: 'cancelled',
    note: 'paid, no refund recorded',
    order: { status: 'cancelled', paymentMethod: 'stripe', paymentStatus: 'paid' },
  },
  {
    file: 'cancelled-refunded',
    kind: 'cancelled',
    note: 'refund recorded',
    order: { status: 'cancelled', paymentMethod: 'stripe', paymentStatus: 'refunded' },
  },
  {
    file: 'ready-pickup',
    kind: 'ready',
    note: 'pickup',
    order: {
      delivery: {
        name: 'Pickup',
        type: 'pickup',
        pickupInstructions: 'Ring the bell at 12 Elm St.',
      },
      deliveryFee: 0,
      amount: 9600,
    } as Partial<Order>,
  },
]

const outDir = path.resolve(process.cwd(), 'email-previews')
mkdirSync(outDir, { recursive: true })

const links: string[] = []
for (const variant of variants) {
  const email = renderOrderEmail(variant.kind, { ...base, order: { ...order, ...variant.order } })
  writeFileSync(path.join(outDir, `${variant.file}.html`), email.html)
  writeFileSync(
    path.join(outDir, `${variant.file}.txt`),
    `Subject: ${email.subject}\n\n${email.text}`,
  )
  links.push(
    `<li><a href="${variant.file}.html">${escapeHtml(email.subject)}</a> <small>(${escapeHtml(variant.note)}; <a href="${variant.file}.txt">plain text</a>)</small></li>`,
  )
}

writeFileSync(
  path.join(outDir, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Order email previews</title>
<body style="font-family:system-ui,sans-serif;max-width:720px;margin:2rem auto;line-height:1.6">
<h1>Order email previews</h1>
<p>Sample data. Made by <code>npm run email:preview</code> from src/lib/email/templates.ts.</p>
<ul>${links.join('\n')}</ul>
</body>`,
)

console.log(`Wrote ${variants.length} emails to ${outDir}. Open index.html in a browser.`)
