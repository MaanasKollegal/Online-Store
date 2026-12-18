/**
 * Order emails (src/lib/email): which emails a change calls for, what they
 * say, and that real orders send each one once, on a real test database.
 *
 * `payload.sendEmail` is replaced by a spy, so nothing is sent anywhere (and
 * no SMTP server is needed). Card payments go through the fake Stripe from
 * tests/helpers/fakeStripe.ts.
 */
import { randomUUID } from 'node:crypto'

import config from '@payload-config'
import { getPayload, type Payload, type SendEmailOptions } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DeliveryMethod, Order, Product } from '@/payload-types'
import { POST as webhook } from '@/app/api/stripe/webhook/route'
import { describeEmailStatus, emailAdapter, emailStatus, parseFrom } from '@/lib/email/config'
import {
  dueEmails,
  flushOrderEmails,
  isReservedTestAddress,
  queueOrderEmails,
} from '@/lib/email/notifications'
import { escapeHtml, renderOrderEmail, type EmailContext } from '@/lib/email/templates'
import { placeOrder } from '@/lib/orders/placeOrder'
import { setStripeForTests } from '@/lib/payments/stripe/client'
import { confirmReturnFromStripe } from '@/lib/payments/stripe/fulfill'

import {
  createFakeStripe,
  FAKE_SECRET_KEY,
  FAKE_WEBHOOK_SECRET,
  type FakeStripe,
} from '../helpers/fakeStripe'

// -----------------------------------------------------------------------------
// Which emails a change calls for (pure)
// -----------------------------------------------------------------------------

describe('dueEmails', () => {
  const manual = { status: 'pending', paymentStatus: 'unpaid', paymentMethod: 'manual' } as const
  const card = { ...manual, paymentMethod: 'stripe' } as const

  it('confirms a pay-after order as soon as it is placed, and alerts the owner', () => {
    expect(dueEmails(null, manual, [])).toEqual({
      send: ['confirmation', 'new_order'],
      covered: [],
    })
  })

  it('waits for the payment before confirming a card order', () => {
    expect(dueEmails(null, card, [])).toEqual({ send: [], covered: [] })
    expect(dueEmails(card, { ...card, paymentStatus: 'paid' }, [])).toEqual({
      send: ['confirmation', 'new_order'],
      covered: ['payment'],
    })
  })

  it('sends "payment received" when a pay-after order is marked paid', () => {
    const sent = ['confirmation', 'new_order']
    expect(dueEmails(manual, { ...manual, paymentStatus: 'paid' }, sent).send).toEqual(['payment'])
  })

  it('follows status changes, each kind once', () => {
    const sent = ['confirmation', 'new_order']
    expect(dueEmails(manual, { ...manual, status: 'ready' }, sent).send).toEqual(['ready'])
    expect(dueEmails(manual, { ...manual, status: 'shipped' }, sent).send).toEqual(['shipped'])
    expect(dueEmails(manual, { ...manual, status: 'shipped' }, [...sent, 'shipped']).send).toEqual(
      [],
    )
    // Saving without a change sends nothing.
    expect(dueEmails(manual, manual, sent).send).toEqual([])
  })

  it('tells the customer about a cancellation only if the order was confirmed', () => {
    const cancelled = { ...card, status: 'cancelled' } as const
    expect(dueEmails(card, cancelled, []).send).toEqual([]) // abandoned card checkout
    expect(dueEmails(manual, { ...manual, status: 'cancelled' }, ['confirmation']).send).toEqual([
      'cancelled',
    ])
  })

  it("doesn't confirm a card payment that arrives after the order was cancelled", () => {
    const cancelled = { ...card, status: 'cancelled' } as const
    expect(dueEmails(cancelled, { ...cancelled, paymentStatus: 'paid' }, [])).toEqual({
      send: [],
      covered: [],
    })
  })
})

describe('reserved test addresses', () => {
  it('recognises example and test domains', () => {
    for (const email of [
      'a@example.com',
      'b@EXAMPLE.org',
      'c@shop.test',
      'd@x.invalid',
      'e@localhost',
    ])
      expect(isReservedTestAddress(email)).toBe(true)
    for (const email of ['ada@gmail.com', 'me@example.co', 'shop@myexample.com'])
      expect(isReservedTestAddress(email)).toBe(false)
  })
})

describe('email settings', () => {
  it('parses the sender', () => {
    expect(parseFrom('Sample Store <orders@shop.dev>')).toEqual({
      name: 'Sample Store',
      address: 'orders@shop.dev',
    })
    expect(parseFrom('"Shop, Inc" <a@b.co>')).toEqual({ name: 'Shop, Inc', address: 'a@b.co' })
    expect(parseFrom('orders@shop.dev')).toEqual({ name: '', address: 'orders@shop.dev' })
    expect(parseFrom('not an address')).toBeNull()
  })

  it('only sends with a host and a valid sender', () => {
    expect(emailStatus({})).toEqual({ sending: false, reason: 'not_configured' })
    expect(emailStatus({ SMTP_HOST: 'smtp.x.dev' })).toEqual({
      sending: false,
      reason: 'missing_from',
    })
    const ok = emailStatus({ SMTP_HOST: 'smtp.x.dev', EMAIL_FROM: 'Shop <o@shop.dev>' })
    expect(ok).toEqual({ sending: true, host: 'smtp.x.dev', from: 'Shop <o@shop.dev>' })
    expect(describeEmailStatus(ok)).toContain('Sending through smtp.x.dev')
    expect(
      describeEmailStatus(
        emailStatus({ SMTP_HOST: 'h', EMAIL_FROM: 'o@shop.dev', EMAIL_REDIRECT_TO: 'me@shop.dev' }),
      ),
    ).toContain('every email goes to me@shop.dev')
  })

  it('uses no adapter (the console) until SMTP is set up', () => {
    expect(emailAdapter({})).toBeUndefined()
    expect(emailAdapter({ SMTP_HOST: 'smtp.x.dev' })).toBeUndefined() // no sender
  })
})

// -----------------------------------------------------------------------------
// What the emails say (pure)
// -----------------------------------------------------------------------------

describe('email templates', () => {
  const order = {
    id: 7,
    orderNumber: 1042,
    customerName: 'Ada <b>Lovelace</b>',
    customerEmail: 'ada@lovelace.dev',
    customerPhone: '4155550100',
    status: 'pending',
    paymentStatus: 'unpaid',
    paymentMethod: 'manual',
    items: [{ quantity: 2, title: 'Chili <Crisp>', unitPrice: 1400, lineTotal: 2800 }],
    subtotal: 2800,
    deliveryFee: 800,
    tax: 0,
    amount: 3600,
    delivery: { name: 'California shipping', type: 'shipping' },
    shippingAddress: {
      firstName: 'Ada',
      lastName: 'Lovelace',
      addressLine1: '1 Market St',
      city: 'San Francisco',
      state: 'CA',
      postalCode: '94105',
    },
    accessToken: 'tok',
  } as unknown as Order

  const ctx = (overrides: Partial<Order> = {}): EmailContext => ({
    order: { ...order, ...overrides },
    store: { name: 'Sample Store', contactEmail: 'hello@shop.dev', accentColor: '#123abc' },
    orderUrl: 'https://shop.dev/orders/tok',
    adminUrl: 'https://shop.dev/admin/collections/orders/7',
    paymentInstructions: 'Pay by Venmo @sample-store.',
  })

  it('escapes everything a person typed', () => {
    const email = renderOrderEmail('confirmation', ctx())
    expect(email.html).not.toContain('<b>Lovelace')
    expect(email.html).toContain(escapeHtml('Chili <Crisp>'))
    expect(email.text).toContain('2 × Chili <Crisp>: $28.00')
  })

  it('confirms a pay-after order with the total, address and instructions', () => {
    const email = renderOrderEmail('confirmation', ctx())
    expect(email.subject).toBe('Order #1042 received · Sample Store')
    expect(email.text).toContain('Total: $36.00')
    expect(email.text).toContain('Pay by Venmo @sample-store.')
    expect(email.text).toContain('San Francisco, CA 94105')
    expect(email.html).toContain('href="https://shop.dev/orders/tok"')
  })

  it('says "paid by card" for a card order', () => {
    const email = renderOrderEmail(
      'confirmation',
      ctx({ paymentMethod: 'stripe', paymentStatus: 'paid' }),
    )
    expect(email.subject).toBe('Order #1042 confirmed · Sample Store')
    expect(email.text).toContain('Paid by card: $36.00')
    expect(email.text).not.toContain('Venmo')
  })

  it.each(['manual', 'stripe'] as const)(
    'does not promise a refund when a paid %s order is cancelled',
    (paymentMethod) => {
      const email = renderOrderEmail(
        'cancelled',
        ctx({ paymentMethod, paymentStatus: 'paid', status: 'cancelled' }),
      )
      for (const body of [email.html, email.text]) {
        expect(body).toContain('payment')
        expect(body).not.toMatch(/refund|business days|haven.t been charged/i)
      }
    },
  )

  it.each([
    ['unpaid', 'No payment is due'],
    ['refunded', 'payment was refunded'],
  ] as const)('reports the recorded %s payment on cancellation', (paymentStatus, message) => {
    const email = renderOrderEmail('cancelled', ctx({ paymentStatus, status: 'cancelled' }))
    for (const body of [email.html, email.text]) {
      expect(body).toContain(message)
      expect(body).not.toContain('business days')
    }
  })

  it('shows a manual payment recorded while the confirmation was waiting', () => {
    const context = ctx({ paymentStatus: 'paid' })
    for (const kind of ['confirmation', 'new_order'] as const) {
      const email = renderOrderEmail(kind, context)
      for (const body of [email.html, email.text]) {
        expect(body).toContain('Payment received')
        expect(body).not.toMatch(/Venmo|Total to pay|Not paid yet|paid by card/i)
      }
    }
  })

  it('links tracking only for https URLs', () => {
    const ok = renderOrderEmail(
      'shipped',
      ctx({ trackingNumber: '1Z999', trackingUrl: 'https://ups.com/t/1Z999' }),
    )
    expect(ok.text).toContain('Tracking number: 1Z999')
    expect(ok.html).toContain('href="https://ups.com/t/1Z999"')
    const bad = renderOrderEmail(
      'shipped',
      ctx({ trackingNumber: '1Z999', trackingUrl: 'javascript:alert(1)' }),
    )
    expect(bad.html).not.toContain('javascript:')
  })

  it('gives the owner the customer, the items and an admin link', () => {
    const email = renderOrderEmail('new_order', ctx({ customerNote: 'Gift wrap please' }))
    expect(email.subject).toBe('New order #1042: $36.00')
    expect(email.text).toContain('ada@lovelace.dev')
    expect(email.text).toContain('Gift wrap please')
    expect(email.html).toContain('https://shop.dev/admin/collections/orders/7')
  })

  it('falls back to the default colour for anything but a hex colour', () => {
    const email = renderOrderEmail('payment', {
      ...ctx(),
      store: { name: 'S', accentColor: 'red;background:url(x)' },
    })
    expect(email.html).not.toContain('url(x)')
  })
})

// -----------------------------------------------------------------------------
// Real orders on the test database
// -----------------------------------------------------------------------------

let payload: Payload
let fake: FakeStripe
let product: Product
let pickup: DeliveryMethod
let sendEmail: ReturnType<typeof vi.fn<(message: SendEmailOptions) => Promise<unknown>>>
const savedEnv = { ...process.env }

const orderById = (id: number) => payload.findByID({ collection: 'orders', id, depth: 0 })

/** The order's Email log, oldest first, as "kind: result". */
async function emailLog(orderId: number): Promise<string[]> {
  const { docs } = await payload.find({
    collection: 'order-emails',
    where: { order: { equals: orderId } },
    sort: 'id',
    pagination: false,
    depth: 0,
  })
  return docs.map((doc) => `${doc.kind}: ${doc.result}`)
}

/** Emails sent so far, as "to | subject". */
const sentEmails = () =>
  sendEmail.mock.calls.map(([message]) => `${String(message.to)} | ${message.subject}`)

async function placePickupOrder(overrides: Record<string, unknown> = {}) {
  const result = await placeOrder(payload, {
    cart: [{ productId: product.id, quantity: 1 }],
    form: {
      email: 'ada@lovelace.dev',
      name: 'Ada Lovelace',
      phone: '415-555-0100',
      deliveryMethod: pickup.id,
      paymentMethod: 'manual',
      expectedTotal: 1500,
      checkoutId: randomUUID(),
      ...overrides,
    },
    serverUrl: 'https://shop.dev',
  })
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`)
  await flushOrderEmails()
  return result.order
}

const postWebhook = (body: string, signature: string) =>
  webhook(
    new Request('https://shop.dev/api/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
      body,
    }),
  )

beforeAll(async () => {
  process.env.STRIPE_SECRET_KEY = FAKE_SECRET_KEY
  process.env.STRIPE_WEBHOOKS_SIGNING_SECRET = FAKE_WEBHOOK_SECRET
  process.env.NEXT_PUBLIC_SERVER_URL = 'https://shop.dev'
  payload = await getPayload({ config })
  await payload.delete({ collection: 'order-emails', where: { id: { exists: true } } })
  await payload.delete({ collection: 'orders', where: { id: { exists: true } } })
  await payload.delete({ collection: 'delivery-methods', where: { id: { exists: true } } })

  const category = await payload.create({
    collection: 'categories',
    data: { title: 'Email test', slug: `email-test-${randomUUID().slice(0, 6)}`, visible: true },
  })
  pickup = await payload.create({
    collection: 'delivery-methods',
    data: { name: 'Pickup', type: 'pickup', fee: 0, pickupInstructions: 'Ring the bell.' },
  })
  product = await payload.create({
    collection: 'products',
    data: {
      _status: 'published',
      title: 'Email Test Sauce',
      slug: `email-test-sauce-${randomUUID().slice(0, 6)}`,
      category: category.id,
      priceInUSDEnabled: true,
      priceInUSD: 1500,
      inventory: 100,
    } as never,
  })
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: {
      acceptingOrders: true,
      paymentOptions: 'card_or_pay_later',
      orderNotificationEmail: 'owner@shop.dev',
    },
  })
  await payload.updateGlobal({
    slug: 'site-settings',
    data: { storeName: 'Sample Store', contactEmail: 'hello@shop.dev' },
  })
})

beforeEach(() => {
  sendEmail = vi.fn<(message: SendEmailOptions) => Promise<unknown>>().mockResolvedValue({})
  payload.sendEmail = sendEmail as Payload['sendEmail']
  fake = createFakeStripe()
  setStripeForTests(fake.stripe)
})

afterAll(async () => {
  await flushOrderEmails()
  setStripeForTests(null)
  process.env = savedEnv
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: { paymentOptions: 'pay_later', orderNotificationEmail: null },
  })
})

describe('emails for real orders', () => {
  it('confirms a pay-after order to the customer and alerts the owner, once', async () => {
    const order = await placePickupOrder()
    expect(sentEmails()).toEqual([
      `ada@lovelace.dev | Order #${order.orderNumber} received · Sample Store`,
      `owner@shop.dev | New order #${order.orderNumber}: $15.00`,
    ])
    const [toCustomer, toOwner] = sendEmail.mock.calls.map(([m]) => m)
    expect(toCustomer.replyTo).toBe('hello@shop.dev')
    expect(toOwner.replyTo).toBe('ada@lovelace.dev')
    expect(String(toCustomer.text)).toContain('Ring the bell.')
    expect(await emailLog(order.id)).toEqual(['confirmation: sent', 'new_order: sent'])
    // The order's "Emails" tab (a join field) lists the same two entries.
    expect((await orderById(order.id)).emails?.docs).toHaveLength(2)
  })

  it('emails "payment received", "ready" and "cancelled" as the owner updates the order', async () => {
    const order = await placePickupOrder()
    sendEmail.mockClear()

    // Quick saves, without waiting for the emails in between: the emails
    // never write to the order, so no save can be undone by them.
    await payload.update({ collection: 'orders', id: order.id, data: { paymentStatus: 'paid' } })
    await payload.update({ collection: 'orders', id: order.id, data: { status: 'ready' } })
    // Saving again without a change sends nothing more.
    await payload.update({ collection: 'orders', id: order.id, data: { status: 'ready' } })
    await payload.update({ collection: 'orders', id: order.id, data: { status: 'cancelled' } })
    await flushOrderEmails()

    expect(sentEmails()).toEqual([
      `ada@lovelace.dev | Payment received for order #${order.orderNumber} · Sample Store`,
      `ada@lovelace.dev | Order #${order.orderNumber} is ready for pickup · Sample Store`,
      `ada@lovelace.dev | Order #${order.orderNumber} was cancelled · Sample Store`,
    ])
    expect(await emailLog(order.id)).toEqual([
      'confirmation: sent',
      'new_order: sent',
      'payment: sent',
      'ready: sent',
      'cancelled: sent',
    ])
    expect((await orderById(order.id)).status).toBe('cancelled')
  })

  it('never emails reserved test addresses (sample data, e2e tests)', async () => {
    const order = await placePickupOrder({ email: 'sample@example.com' })
    await payload.update({ collection: 'orders', id: order.id, data: { status: 'ready' } })
    await flushOrderEmails()
    expect(sendEmail).not.toHaveBeenCalled()
    // Logged as "Not sent", with the reason, so the owner can see why.
    expect(await emailLog(order.id)).toEqual([
      'confirmation: skipped',
      'new_order: skipped',
      'ready: skipped',
    ])
  })

  it('logs a failed email instead of breaking the checkout, and does not retry it', async () => {
    sendEmail.mockRejectedValueOnce(new Error('SMTP says no'))
    const order = await placePickupOrder()
    expect(order.status).toBe('pending') // the order itself went through
    expect(await emailLog(order.id)).toEqual(['confirmation: failed', 'new_order: sent'])
    const { docs } = await payload.find({
      collection: 'order-emails',
      where: { order: { equals: order.id }, result: { equals: 'failed' } },
      depth: 0,
    })
    expect(docs[0].to).toBe('ada@lovelace.dev')
    expect(docs[0].detail).toContain('SMTP says no')
  })

  it('logs the owner alert as not sent when there is no address for it', async () => {
    await payload.updateGlobal({
      slug: 'checkout-settings',
      data: { orderNotificationEmail: null },
    })
    await payload.updateGlobal({ slug: 'site-settings', data: { contactEmail: null } })
    try {
      const order = await placePickupOrder()
      expect(sentEmails()).toEqual([
        `ada@lovelace.dev | Order #${order.orderNumber} received · Sample Store`,
      ])
      expect(await emailLog(order.id)).toEqual(['confirmation: sent', 'new_order: skipped'])
    } finally {
      await payload.updateGlobal({
        slug: 'checkout-settings',
        data: { orderNotificationEmail: 'owner@shop.dev' },
      })
      await payload.updateGlobal({
        slug: 'site-settings',
        data: { contactEmail: 'hello@shop.dev' },
      })
    }
  })

  it('keeps an early full refund quiet even when the payment event is delivered later', async () => {
    const placed = await placePickupOrder({ paymentMethod: 'stripe' })
    const order = await orderById(placed.id)
    const paid = fake.pay(order.stripeCheckoutSessionId!)
    const refund = fake.signedEvent('charge.refunded', {
      id: 'ch_refunded_first',
      object: 'charge',
      payment_intent: paid.payment_intent,
      metadata: paid.metadata,
      amount: order.amount,
      amount_refunded: order.amount,
      refunded: true,
    })
    const completed = fake.signedEvent('checkout.session.completed', paid)
    for (const event of [refund, completed, refund]) {
      expect((await postWebhook(event.body, event.signature)).status).toBe(200)
      await flushOrderEmails()
    }
    const saved = await orderById(order.id)
    expect(saved.paymentStatus).toBe('refunded')
    expect(saved.stripePaymentIntentId).toBe(paid.payment_intent)
    expect(saved.paidAt).toBeTruthy()
    expect(sendEmail).not.toHaveBeenCalled()
    expect(await emailLog(order.id)).toEqual([])
  })

  it('checks the latest refund status before sending a delayed payment alert', async () => {
    const placed = await placePickupOrder({ paymentMethod: 'stripe' })
    await payload.update({
      collection: 'orders',
      id: placed.id,
      data: { paymentStatus: 'refunded' },
    })
    await flushOrderEmails()
    // Simulate an earlier payment event reaching the queue after the refund.
    await queueOrderEmails(payload, placed, { ...placed, paymentStatus: 'paid' })
    expect(sendEmail).not.toHaveBeenCalled()
    expect(await emailLog(placed.id)).toEqual([])
  })

  it('still confirms a paid order once if a partial refund arrives first', async () => {
    const placed = await placePickupOrder({ paymentMethod: 'stripe' })
    const order = await orderById(placed.id)
    const paid = fake.pay(order.stripeCheckoutSessionId!)
    const refund = fake.signedEvent('charge.refunded', {
      id: 'ch_partial_first',
      object: 'charge',
      payment_intent: paid.payment_intent,
      metadata: paid.metadata,
      amount: order.amount,
      amount_refunded: 100,
      refunded: false,
    })
    const completed = fake.signedEvent('checkout.session.completed', paid)
    for (const event of [refund, completed, refund]) {
      expect((await postWebhook(event.body, event.signature)).status).toBe(200)
      await flushOrderEmails()
    }
    const saved = await orderById(order.id)
    expect(saved.paymentStatus).toBe('paid')
    expect(saved.internalNotes?.match(/Partly refunded/g)).toHaveLength(1)
    expect(await emailLog(order.id)).toEqual([
      'payment: skipped',
      'confirmation: sent',
      'new_order: sent',
    ])
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })

  it('confirms a card order only once Stripe says it is paid, then never twice', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 1 }],
      form: {
        email: 'grace@hopper.dev',
        name: 'Grace Hopper',
        phone: '415-555-0101',
        deliveryMethod: pickup.id,
        paymentMethod: 'stripe',
        expectedTotal: 1500,
        checkoutId: randomUUID(),
      },
      serverUrl: 'https://shop.dev',
    })
    if (!result.ok) throw new Error(result.message)
    await flushOrderEmails()
    expect(sendEmail).not.toHaveBeenCalled() // not paid yet

    const order = await orderById(result.order.id)
    const session = fake.pay(order.stripeCheckoutSessionId!)
    const event = fake.signedEvent('checkout.session.completed', session)
    expect((await postWebhook(event.body, event.signature)).status).toBe(200)
    await flushOrderEmails()

    expect(sentEmails()).toEqual([
      `grace@hopper.dev | Order #${order.orderNumber} confirmed · Sample Store`,
      `owner@shop.dev | New order #${order.orderNumber}: $15.00, paid by card`,
    ])
    expect(await emailLog(order.id)).toEqual([
      'payment: skipped', // covered by the confirmation ("Paid by card")
      'confirmation: sent',
      'new_order: sent',
    ])

    // The customer comes back to the order page and Stripe redelivers the event.
    await confirmReturnFromStripe(payload, await orderById(order.id), session.id)
    await postWebhook(event.body, event.signature)
    await flushOrderEmails()
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })
})
