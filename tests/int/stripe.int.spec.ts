/**
 * Card payments (Phase 3): Stripe settings, the Checkout Session we ask for,
 * the checkout with a card, the webhook, and the order page's confirmation.
 *
 * Stripe itself is replaced by tests/helpers/fakeStripe.ts, which plugs into
 * the real Stripe SDK in place of the network. Webhook events are signed
 * with a test secret exactly as Stripe signs them, and fed to the real route
 * handler (src/app/api/stripe/webhook/route.ts).
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { DeliveryMethod, Order, Product } from '@/payload-types'
import { POST as webhook } from '@/app/api/stripe/webhook/route'
import { placeOrder } from '@/lib/orders/placeOrder'
import { startPaymentFor } from '@/lib/payments'
import { availablePaymentMethods, choosePaymentMethod } from '@/lib/payments/options'
import { setStripeForTests } from '@/lib/payments/stripe/client'
import { describeStripeStatus, stripeStatus } from '@/lib/payments/stripe/config'
import { confirmReturnFromStripe, STRIPE_WEBHOOK_EVENTS } from '@/lib/payments/stripe/fulfill'
import {
  AmountMismatchError,
  checkoutSessionParams,
  CHECKOUT_SESSION_MINUTES,
} from '@/lib/payments/stripe/session'

import {
  createFakeStripe,
  FAKE_SECRET_KEY,
  FAKE_WEBHOOK_SECRET,
  type FakeStripe,
} from '../helpers/fakeStripe'

// -----------------------------------------------------------------------------
// Settings and pure helpers
// -----------------------------------------------------------------------------

describe('Stripe settings', () => {
  it('needs a secret key', () => {
    expect(stripeStatus({})).toEqual({ ready: false, reason: 'missing_key' })
    expect(stripeStatus({ STRIPE_SECRET_KEY: 'pk_test_abc' })).toEqual({
      ready: false,
      reason: 'invalid_key',
    })
  })

  it('accepts test keys, and says when the webhook secret is missing', () => {
    expect(stripeStatus({ STRIPE_SECRET_KEY: 'sk_test_abc123' })).toEqual({
      ready: true,
      mode: 'test',
      webhookSecret: false,
    })
    const both = stripeStatus({
      STRIPE_SECRET_KEY: 'rk_test_abc123',
      STRIPE_WEBHOOKS_SIGNING_SECRET: 'whsec_x',
    })
    expect(both).toEqual({ ready: true, mode: 'test', webhookSecret: true })
    expect(describeStripeStatus(both)).toContain('test mode')
  })

  it('refuses live keys unless STRIPE_LIVE_MODE=true', () => {
    expect(stripeStatus({ STRIPE_SECRET_KEY: 'sk_live_abc123' })).toEqual({
      ready: false,
      reason: 'live_key_refused',
    })
    expect(
      stripeStatus({ STRIPE_SECRET_KEY: 'sk_live_abc123', STRIPE_LIVE_MODE: 'true' }),
    ).toMatchObject({ ready: true, mode: 'live' })
  })
})

describe('payment choices', () => {
  it('offers cards only when the setting allows it and Stripe is set up', () => {
    expect(availablePaymentMethods('pay_later', true)).toEqual(['manual'])
    expect(availablePaymentMethods('card', true)).toEqual(['stripe'])
    expect(availablePaymentMethods('card_or_pay_later', true)).toEqual(['stripe', 'manual'])
    // No keys: fall back to pay after ordering instead of closing the shop.
    expect(availablePaymentMethods('card', false)).toEqual(['manual'])
    expect(availablePaymentMethods(undefined, true)).toEqual(['manual'])
  })

  it("takes the customer's pick if offered, else the only option", () => {
    expect(choosePaymentMethod(['stripe', 'manual'], 'manual')).toBe('manual')
    expect(choosePaymentMethod(['stripe', 'manual'], undefined)).toBe('stripe')
    expect(choosePaymentMethod(['manual'], 'stripe')).toBeNull()
  })
})

describe('Checkout Session parameters', () => {
  const order = {
    id: 7,
    orderNumber: 1007,
    accessToken: 'x'.repeat(43),
    customerEmail: 'ada@example.com',
    items: [
      { product: 1, quantity: 2, title: 'Chili Crisp', unitPrice: 1200, lineTotal: 2400 },
      { product: 2, quantity: 1, title: 'Linen Dress', unitPrice: 6800, lineTotal: 6800 },
    ],
    subtotal: 9200,
    deliveryFee: 500,
    tax: 0,
    amount: 9700,
    delivery: { name: 'Local drop-off' },
  } as unknown as Order

  it("charges the order's own lines, delivery fee and total", () => {
    const now = new Date('2026-12-18T10:00:00Z')
    const params = checkoutSessionParams(
      order,
      { confirmationUrl: 'https://shop.test/orders/abc' },
      now,
    )
    expect(params.mode).toBe('payment')
    expect(params.line_items?.map((l) => [l.price_data?.product_data?.name, l.quantity])).toEqual([
      ['Chili Crisp', 2],
      ['Linen Dress', 1],
      ['Delivery: Local drop-off', 1],
    ])
    expect(params.line_items?.every((l) => l.price_data?.currency === 'usd')).toBe(true)
    expect(params.metadata).toEqual({ orderId: '7', orderNumber: '1007' })
    expect(params.client_reference_id).toBe('7')
    expect(params.success_url).toBe('https://shop.test/orders/abc?session_id={CHECKOUT_SESSION_ID}')
    expect(params.cancel_url).toBe('https://shop.test/orders/abc?payment=cancelled')
    expect(params.expires_at).toBe(now.getTime() / 1000 + CHECKOUT_SESSION_MINUTES * 60)
  })

  it("refuses when the lines don't add up to the order total", () => {
    expect(() =>
      checkoutSessionParams({ ...order, amount: 9600 }, { confirmationUrl: 'https://x.test' }),
    ).toThrow(AmountMismatchError)
  })
})

// -----------------------------------------------------------------------------
// Checkout, webhook and order page against a real database
// -----------------------------------------------------------------------------

let payload: Payload
let fake: FakeStripe
let product: Product
let shipping: DeliveryMethod
const savedEnv = { ...process.env }

const stockOf = async (id: number) =>
  (await payload.findByID({ collection: 'products', id, depth: 0 })).inventory

const orderById = (id: number) => payload.findByID({ collection: 'orders', id, depth: 0 })

/** A valid California-shipping checkout form, paying by card unless overridden. */
const form = (overrides: Record<string, unknown> = {}) => ({
  email: 'card@example.com',
  name: 'Grace Hopper',
  phone: '415-555-0100',
  deliveryMethod: shipping.id,
  addressLine1: '1 Market St',
  city: 'San Francisco',
  state: 'CA',
  postalCode: '94105',
  paymentMethod: 'stripe',
  expectedTotal: 2 * 1200 + 800,
  checkoutId: randomUUID(),
  ...overrides,
})

/** Place a card order for 2 × the test product; returns the order and its session. */
async function placeCardOrder() {
  const result = await placeOrder(payload, {
    cart: [{ productId: product.id, quantity: 2 }],
    form: form(),
    serverUrl: 'https://shop.test',
  })
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`)
  const order = await orderById(result.order.id)
  return { result, order, session: fake.sessions.get(order.stripeCheckoutSessionId!)! }
}

const postWebhook = (body: string, signature: string) =>
  webhook(
    new Request('https://shop.test/api/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
      body,
    }),
  )

beforeAll(async () => {
  process.env.STRIPE_SECRET_KEY = FAKE_SECRET_KEY
  process.env.STRIPE_WEBHOOKS_SIGNING_SECRET = FAKE_WEBHOOK_SECRET
  payload = await getPayload({ config })
  await payload.delete({ collection: 'orders', where: { id: { exists: true } } })
  await payload.delete({ collection: 'delivery-methods', where: { id: { exists: true } } })

  const category = await payload.create({
    collection: 'categories',
    data: { title: 'Stripe test', slug: `stripe-test-${randomUUID().slice(0, 6)}`, visible: true },
  })
  shipping = await payload.create({
    collection: 'delivery-methods',
    data: { name: 'California shipping', type: 'shipping', fee: 800, allowedStates: ['CA'] },
  })
  product = await payload.create({
    collection: 'products',
    data: {
      _status: 'published',
      title: 'Card Test Sauce',
      slug: `card-test-sauce-${randomUUID().slice(0, 6)}`,
      category: category.id,
      priceInUSDEnabled: true,
      priceInUSD: 1200,
      inventory: 100,
    } as never,
  })
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: { acceptingOrders: true, paymentOptions: 'card_or_pay_later' },
  })
})

beforeEach(() => {
  fake = createFakeStripe()
  setStripeForTests(fake.stripe)
})

afterAll(async () => {
  setStripeForTests(null)
  process.env = savedEnv
  await payload.updateGlobal({ slug: 'checkout-settings', data: { paymentOptions: 'pay_later' } })
})

describe('checkout with a card', () => {
  it('saves the order, then sends the customer to a Stripe page for its total', async () => {
    const stockBefore = await stockOf(product.id)
    const { result, order, session } = await placeCardOrder()

    expect(result.payment).toEqual({ kind: 'redirect', url: session.url })
    expect(order).toMatchObject({ paymentMethod: 'stripe', paymentStatus: 'unpaid' })
    expect(session.amount_total).toBe(order.amount)
    expect(session.metadata.orderId).toBe(String(order.id))
    expect(session.success_url).toBe(
      `https://shop.test/orders/${order.accessToken}?session_id={CHECKOUT_SESSION_ID}`,
    )
    const create = fake.requests.find((r) => r.method === 'POST')!
    expect(create.params.get('line_items[1][price_data][product_data][name]')).toBe(
      'Delivery: California shipping',
    )
    expect(await stockOf(product.id)).toBe((stockBefore ?? 0) - 2)
  })

  it('reuses the open Stripe page when the same checkout is sent again', async () => {
    const submitted = form()
    const first = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 2 }],
      form: submitted,
    })
    const again = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 2 }],
      form: submitted,
    })
    expect(first.ok && again.ok && again.order.id === first.order.id).toBe(true)
    expect(again.ok && again.payment).toEqual(first.ok && first.payment)
    expect(fake.requests.filter((r) => r.method === 'POST')).toHaveLength(1)
  })

  it('refuses a card when the shop only takes pay-after-ordering', async () => {
    await payload.updateGlobal({ slug: 'checkout-settings', data: { paymentOptions: 'pay_later' } })
    const result = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 1 }],
      form: form({ expectedTotal: 2000 }),
    })
    await payload.updateGlobal({
      slug: 'checkout-settings',
      data: { paymentOptions: 'card_or_pay_later' },
    })
    expect(result).toMatchObject({ ok: false, code: 'invalid' })
    expect(!result.ok && result.fieldErrors?.paymentMethod).toBeTruthy()
  })

  it('falls back to pay-after-ordering when no Stripe key is set', async () => {
    delete process.env.STRIPE_SECRET_KEY
    const result = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 1 }],
      form: form({ paymentMethod: '', expectedTotal: 2000 }),
    })
    process.env.STRIPE_SECRET_KEY = FAKE_SECRET_KEY
    expect(result.ok && result.order.paymentMethod).toBe('manual')
    expect(result.ok && result.payment).toEqual({ kind: 'none' })
  })

  it('keeps the order when Stripe is down, and "Pay now" works later', async () => {
    fake.failNext()
    const result = await placeOrder(payload, {
      cart: [{ productId: product.id, quantity: 1 }],
      form: form({ expectedTotal: 2000 }),
    })
    if (!result.ok) throw new Error(result.message)
    expect(result.payment.kind).toBe('failed')
    const order = await orderById(result.order.id)
    expect(order).toMatchObject({ paymentStatus: 'unpaid', stockReserved: true })

    const retry = await startPaymentFor(payload, order)
    expect(retry.kind).toBe('redirect')
  })
})

describe('webhook event list', () => {
  it('`npm run stripe:listen` forwards exactly the events the webhook handles', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>
    }
    const script = pkg.scripts['stripe:listen']
    const events = /--events (\S+)/.exec(script)?.[1].split(',') ?? []
    expect([...events].sort()).toEqual([...STRIPE_WEBHOOK_EVENTS].sort())
    expect(script).toContain('--forward-to localhost:3000/api/stripe/webhook')
  })
})

describe('Stripe webhook', () => {
  it('rejects requests without a valid signature', async () => {
    const { body } = fake.signedEvent('checkout.session.completed', {})
    const response = await postWebhook(body, 't=1,v1=forged')
    expect(response.status).toBe(400)
  })

  it('answers 503 while webhooks are not set up', async () => {
    delete process.env.STRIPE_WEBHOOKS_SIGNING_SECRET
    const { body, signature } = fake.signedEvent('checkout.session.completed', {})
    const response = await postWebhook(body, signature)
    process.env.STRIPE_WEBHOOKS_SIGNING_SECRET = FAKE_WEBHOOK_SECRET
    expect(response.status).toBe(503)
  })

  it('marks the order paid once, credited to Stripe', async () => {
    const { order, session } = await placeCardOrder()
    const paid = fake.pay(session.id)
    const event = fake.signedEvent('checkout.session.completed', paid)

    const response = await postWebhook(event.body, event.signature)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: 'paid' })

    const updated = await orderById(order.id)
    expect(updated).toMatchObject({
      paymentStatus: 'paid',
      stripePaymentIntentId: paid.payment_intent,
      status: 'pending',
    })
    expect(updated.paidAt).toBeTruthy()
    expect(updated.statusHistory?.at(-1)).toMatchObject({
      changedBy: 'Stripe',
      note: 'Payment: Not paid yet → Paid',
    })

    // Stripe may deliver the same event again: nothing changes.
    const repeat = await postWebhook(event.body, event.signature)
    expect(await repeat.json()).toMatchObject({ outcome: 'already_paid' })
    expect((await orderById(order.id)).statusHistory).toHaveLength(updated.statusHistory!.length)
  })

  it("doesn't mark an order paid when Stripe charged a different amount", async () => {
    const { order, session } = await placeCardOrder()
    const paid = fake.pay(session.id, { amount_total: 1 })
    const event = fake.signedEvent('checkout.session.completed', paid)
    expect(await (await postWebhook(event.body, event.signature)).json()).toMatchObject({
      outcome: 'amount_mismatch',
    })
    const updated = await orderById(order.id)
    expect(updated.paymentStatus).toBe('unpaid')
    expect(updated.internalNotes).toContain("doesn't match the order total")
  })

  it('cancels an unpaid order when its payment page expires, putting stock back', async () => {
    const { order, session } = await placeCardOrder()
    const stockWhileHeld = await stockOf(product.id)
    const event = fake.signedEvent('checkout.session.expired', fake.expire(session.id))

    expect(await (await postWebhook(event.body, event.signature)).json()).toMatchObject({
      outcome: 'cancelled',
    })
    const updated = await orderById(order.id)
    expect(updated).toMatchObject({ status: 'cancelled', stockReserved: false })
    expect(updated.internalNotes).toContain('payment page expired')
    expect(await stockOf(product.id)).toBe((stockWhileHeld ?? 0) + 2)
  })

  it('ignores an expired page when a newer one is open for the order', async () => {
    const { order, session: first } = await placeCardOrder()
    fake.expire(first.id)
    // "Pay now" opened a fresh page after the first one expired.
    const retry = await startPaymentFor(payload, order)
    expect(retry.kind).toBe('redirect')

    const event = fake.signedEvent('checkout.session.expired', fake.sessions.get(first.id))
    expect(await (await postWebhook(event.body, event.signature)).json()).toMatchObject({
      outcome: 'ignored',
    })
    expect((await orderById(order.id)).status).toBe('pending')
  })

  it('records refunds made in the Stripe Dashboard', async () => {
    const { order, session } = await placeCardOrder()
    const paid = fake.pay(session.id)
    const completed = fake.signedEvent('checkout.session.completed', paid)
    await postWebhook(completed.body, completed.signature)

    const charge = { id: 'ch_test_1', object: 'charge', payment_intent: paid.payment_intent }
    const partial = fake.signedEvent('charge.refunded', {
      ...charge,
      amount: order.amount,
      amount_refunded: 500,
      refunded: false,
    })
    expect(await (await postWebhook(partial.body, partial.signature)).json()).toMatchObject({
      outcome: 'noted',
    })
    expect((await orderById(order.id)).internalNotes).toContain('Partly refunded')

    const full = fake.signedEvent('charge.refunded', {
      ...charge,
      amount: order.amount,
      amount_refunded: order.amount,
      refunded: true,
    })
    expect(await (await postWebhook(full.body, full.signature)).json()).toMatchObject({
      outcome: 'refunded',
    })
    expect((await orderById(order.id)).paymentStatus).toBe('refunded')
  })
})

describe('coming back from Stripe', () => {
  it('confirms the payment from the return link, but only for its own order', async () => {
    const { order: mine } = await placeCardOrder()
    const { session: theirs } = await placeCardOrder()
    fake.pay(theirs.id)

    // Someone else's paid session id pasted onto my order page: ignored.
    expect(await confirmReturnFromStripe(payload, mine, theirs.id)).toBe('ignored')
    expect((await orderById(mine.id)).paymentStatus).toBe('unpaid')

    const myPaid = fake.pay(mine.stripeCheckoutSessionId!)
    expect(await confirmReturnFromStripe(payload, mine, myPaid.id)).toBe('paid')
    expect((await orderById(mine.id)).paymentStatus).toBe('paid')
  })
})
