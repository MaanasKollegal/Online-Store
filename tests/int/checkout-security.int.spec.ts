/**
 * Security regression tests for the cart, checkout, orders and the Stripe
 * webhook. Each `describe` matches one finding of the checkout security
 * review (docs/SECURITY-CHECKOUT.md), so a test failing here means an attack
 * that was closed is open again.
 *
 *   1. fake-order spam and stock holds  → checkout limits (src/lib/orders/limits.ts)
 *   2. unused plugin collections        → admin-only carts/addresses (src/plugins.ts)
 *   3. checkout ID replay               → same-email check (src/lib/orders/placeOrder.ts)
 *   4. links in customer text           → text-safety rules (src/lib/checkout/schema.ts)
 *   5. webhook hardening                → src/app/api/stripe/webhook/route.ts
 *
 * The other suites run with CHECKOUT_LIMITS=off (vitest.config.mts); the
 * limit tests here pass explicit limits to placeOrder(), which switches them
 * back on for that call.
 */
import { randomUUID } from 'node:crypto'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { DeliveryMethod, Product, User } from '@/payload-types'
import { POST as webhook } from '@/app/api/stripe/webhook/route'
import { parseCheckout } from '@/lib/checkout/schema'
import { flushOrderEmails } from '@/lib/email/notifications'
import {
  checkOrderLimits,
  limitsDisabled,
  networkKey,
  ORDER_LIMITS,
  resetNetworkLimitsForTests,
  type OrderLimits,
} from '@/lib/orders/limits'
import { placeOrder } from '@/lib/orders/placeOrder'
import { setStripeForTests } from '@/lib/payments/stripe/client'

import { createFakeStripe, FAKE_SECRET_KEY, FAKE_WEBHOOK_SECRET } from '../helpers/fakeStripe'

let payload: Payload
let pickup: DeliveryMethod
let product: Product
let categoryId: number
const savedEnv = { ...process.env }

/** Limits that never trigger, so each test can tighten just the one it checks. */
const NO_LIMITS: OrderLimits = {
  openUnpaidPerEmail: 1000,
  perEmailPerDay: 1000,
  perNetworkPerHour: 1000,
  storeUnpaidPerDay: null,
}

/**
 * A real-looking customer domain: reserved test domains (example.com, .test)
 * skip the per-email limits by design. No SMTP is configured in the tests,
 * so emails to it are only printed by Payload's console adapter.
 */
const customer = (name: string) => `${name}-${randomUUID().slice(0, 8)}@customer-mail.com`

/** A valid pickup checkout for one $12 item. */
const form = (overrides: Record<string, unknown> = {}) => ({
  email: customer('shopper'),
  name: 'Ada Lovelace',
  phone: '(415) 555-0123',
  deliveryMethod: pickup.id,
  expectedTotal: 1200,
  checkoutId: randomUUID(),
  ...overrides,
})

const order = (
  overrides: Record<string, unknown> = {},
  extra: { network?: string | null; limits?: OrderLimits } = {},
) =>
  placeOrder(payload, {
    cart: [{ productId: product.id, quantity: 1 }],
    form: form(overrides),
    network: null,
    limits: NO_LIMITS,
    ...extra,
  })

const stock = async () =>
  (await payload.findByID({ collection: 'products', id: product.id, depth: 0 })).inventory

const clearOrders = () => payload.delete({ collection: 'orders', where: { id: { exists: true } } })

beforeAll(async () => {
  payload = await getPayload({ config })
  await clearOrders()
  const category = await payload.create({
    collection: 'categories',
    data: {
      title: 'Security test collection',
      slug: `security-test-${randomUUID().slice(0, 6)}`,
      visible: true,
    },
  })
  categoryId = category.id
  pickup = await payload.create({
    collection: 'delivery-methods',
    data: { name: 'Security test pickup', type: 'pickup', fee: 0 },
  })
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: { acceptingOrders: true, maxQuantityPerItem: 10, paymentOptions: 'pay_later' },
  })
})

beforeEach(async () => {
  await flushOrderEmails()
  await clearOrders()
  resetNetworkLimitsForTests()
  product = await payload.create({
    collection: 'products',
    data: {
      _status: 'published',
      title: 'Security Test Sauce',
      slug: `security-test-sauce-${randomUUID().slice(0, 6)}`,
      category: categoryId,
      priceInUSDEnabled: true,
      priceInUSD: 1200,
      inventory: 100,
    } as never,
  })
})

afterAll(async () => {
  await flushOrderEmails()
  process.env = savedEnv
})

// -----------------------------------------------------------------------------
// 1. Fake-order spam and stock holds
// -----------------------------------------------------------------------------

describe('checkout limits', () => {
  it('ships with limits switched on, and only CHECKOUT_LIMITS=off turns them off', () => {
    expect(ORDER_LIMITS.openUnpaidPerEmail).toBeGreaterThan(0)
    expect(ORDER_LIMITS.storeUnpaidPerDay).not.toBeNull()
    expect(limitsDisabled({})).toBe(false)
    expect(limitsDisabled({ CHECKOUT_LIMITS: 'on' })).toBe(false)
    expect(limitsDisabled({ CHECKOUT_LIMITS: 'OFF' })).toBe(true)
  })

  it('caps open unpaid orders per email, and paying or cancelling frees a slot', async () => {
    const limits = { ...NO_LIMITS, openUnpaidPerEmail: 2 }
    const email = customer('repeat')
    const first = await order({ email }, { limits })
    const second = await order({ email }, { limits })
    expect(first.ok && second.ok).toBe(true)

    const before = await stock()
    const third = await order({ email }, { limits })
    expect(third).toMatchObject({ ok: false, code: 'too_many' })
    // Refused before any stock was taken.
    expect(await stock()).toBe(before)

    if (!first.ok || !second.ok) throw new Error('setup failed')
    await payload.update({
      collection: 'orders',
      id: first.order.id,
      data: { paymentStatus: 'paid' },
    })
    expect((await order({ email }, { limits })).ok).toBe(true)

    await payload.update({
      collection: 'orders',
      id: second.order.id,
      data: { status: 'cancelled' },
    })
    expect((await order({ email }, { limits })).ok).toBe(true)
  })

  it('caps orders per email per day, paid or not', async () => {
    const limits = { ...NO_LIMITS, perEmailPerDay: 2 }
    const email = customer('daily')
    for (let i = 0; i < 2; i++) {
      const placed = await order({ email }, { limits })
      if (!placed.ok) throw new Error(placed.message)
      await payload.update({
        collection: 'orders',
        id: placed.order.id,
        data: { paymentStatus: 'paid' },
      })
    }
    expect(await order({ email }, { limits })).toMatchObject({ ok: false, code: 'too_many' })
    // Another address is unaffected.
    expect((await order({}, { limits })).ok).toBe(true)
    // The window is 24 hours from each order's creation time.
    const tomorrow = Date.now() + 25 * 60 * 60 * 1000
    expect(await checkOrderLimits(payload, { email, network: null, limits, now: tomorrow })).toBe(
      null,
    )
  })

  it('does not apply per-email limits to reserved test addresses (sample data, e2e)', async () => {
    const limits = { ...NO_LIMITS, openUnpaidPerEmail: 1, perEmailPerDay: 1 }
    for (let i = 0; i < 3; i++) {
      expect((await order({ email: 'seed@example.com' }, { limits })).ok).toBe(true)
    }
  })

  it('caps orders per network per hour', async () => {
    const limits = { ...NO_LIMITS, perNetworkPerHour: 2 }
    const network = '203.0.113.7'
    expect((await order({}, { network, limits })).ok).toBe(true)
    expect((await order({}, { network, limits })).ok).toBe(true)
    expect(await order({}, { network, limits })).toMatchObject({ ok: false, code: 'too_many' })
    // Another network, and no known network, are unaffected.
    expect((await order({}, { network: '198.51.100.9', limits })).ok).toBe(true)
    expect((await order({}, { network: null, limits })).ok).toBe(true)
  })

  it('only counts orders that were actually placed towards the network limit', async () => {
    const limits = { ...NO_LIMITS, perNetworkPerHour: 1 }
    const network = '203.0.113.8'
    // A refused attempt (wrong total) doesn't use up the network's allowance.
    expect(await order({ expectedTotal: 1 }, { network, limits })).toMatchObject({
      ok: false,
      code: 'total_changed',
    })
    expect((await order({}, { network, limits })).ok).toBe(true)
  })

  it('works out network keys: IPv6 by /64, loopback and unknown not limited', () => {
    expect(networkKey('203.0.113.7')).toBe('203.0.113.7')
    expect(networkKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(networkKey('127.0.0.1')).toBeNull()
    expect(networkKey('::1')).toBeNull()
    expect(networkKey('unknown')).toBeNull()
    expect(networkKey(null)).toBeNull()
  })

  it('pauses checkout store-wide when too many unpaid orders pile up', async () => {
    const limits = { ...NO_LIMITS, storeUnpaidPerDay: 2 }
    const first = await order({}, { limits })
    expect((await order({}, { limits })).ok).toBe(true)
    // Different people, networks and test addresses alike.
    expect(await order({}, { limits })).toMatchObject({ ok: false, code: 'too_many' })
    expect(await order({ email: 'seed@example.com' }, { limits })).toMatchObject({
      ok: false,
      code: 'too_many',
    })

    // Cancelling (or being paid) re-opens checkout.
    if (!first.ok) throw new Error(first.message)
    await payload.update({
      collection: 'orders',
      id: first.order.id,
      data: { status: 'cancelled' },
    })
    expect((await order({}, { limits })).ok).toBe(true)
  })

  it('never blocks a double submit of an order that already exists', async () => {
    const limits = { ...NO_LIMITS, openUnpaidPerEmail: 1 }
    const fields = { email: customer('double'), checkoutId: randomUUID() }
    const first = await order(fields, { limits })
    const again = await order(fields, { limits })
    expect(first.ok && again.ok).toBe(true)
    if (first.ok && again.ok) expect(again.order.id).toBe(first.order.id)
  })
})

// -----------------------------------------------------------------------------
// 2. Unused plugin collections
// -----------------------------------------------------------------------------

describe('unused plugin collections', () => {
  let shopper: User
  let admin: User

  beforeAll(async () => {
    const make = (email: string, roles: ('admin' | 'customer')[]) =>
      payload.create({
        collection: 'users',
        data: { email, password: `pw-${randomUUID()}`, roles } as never,
      })
    admin = await make(`admin-${randomUUID().slice(0, 6)}@example.com`, ['admin'])
    shopper = await make(`customer-${randomUUID().slice(0, 6)}@example.com`, ['customer'])
  })

  const cartData = () => ({ items: [{ product: product.id, quantity: 5 }], currency: 'USD' })

  it('refuses carts from visitors (POST /api/carts) and logged-in customers', async () => {
    await expect(
      payload.create({ collection: 'carts', data: cartData() as never, overrideAccess: false }),
    ).rejects.toThrow(/not allowed/i)
    await expect(
      payload.create({
        collection: 'carts',
        data: cartData() as never,
        user: shopper,
        overrideAccess: false,
      }),
    ).rejects.toThrow(/not allowed/i)
  })

  it('hides carts from everyone but admins', async () => {
    await payload.create({ collection: 'carts', data: cartData() as never })
    await expect(payload.find({ collection: 'carts', overrideAccess: false })).rejects.toThrow(
      /not allowed/i,
    )
    const asAdmin = await payload.find({ collection: 'carts', user: admin, overrideAccess: false })
    expect(asAdmin.totalDocs).toBeGreaterThan(0)
  })

  it('refuses saved addresses from logged-in customers', async () => {
    await expect(
      payload.create({
        collection: 'addresses',
        data: {
          customer: shopper.id,
          firstName: 'Ada',
          addressLine1: '1 Market St',
          city: 'San Francisco',
          state: 'CA',
          postalCode: '94105',
          country: 'US',
        } as never,
        user: shopper,
        overrideAccess: false,
      }),
    ).rejects.toThrow(/not allowed/i)
  })
})

// -----------------------------------------------------------------------------
// 3. Checkout ID replay
// -----------------------------------------------------------------------------

describe('reusing a checkout ID', () => {
  it("never hands another shopper's order to a different email", async () => {
    const checkoutId = randomUUID()
    const victim = await order({ email: customer('victim'), checkoutId })
    if (!victim.ok) throw new Error(victim.message)
    const before = await stock()

    const replay = await order({ email: customer('attacker'), checkoutId })
    expect(replay).toMatchObject({ ok: false, code: 'already_placed' })
    // Nothing about the victim's order leaks: no order, no token, no payment link.
    expect(JSON.stringify(replay)).not.toContain(victim.order.accessToken)
    expect(await stock()).toBe(before)
    expect((await payload.count({ collection: 'orders' })).totalDocs).toBe(1)
  })

  it('still returns the order to the same email, whatever its letter case', async () => {
    const checkoutId = randomUUID()
    const email = customer('same')
    const first = await order({ email, checkoutId })
    const again = await order({ email: email.toUpperCase(), checkoutId })
    expect(first.ok && again.ok).toBe(true)
    if (first.ok && again.ok) expect(again.order.id).toBe(first.order.id)
  })
})

// -----------------------------------------------------------------------------
// 4. Links and control characters in customer text
// -----------------------------------------------------------------------------

describe('customer text that ends up in emails', () => {
  const base = {
    email: 'ada@customer-mail.com',
    name: 'Ada Lovelace',
    deliveryMethod: 1,
    addressLine1: '1 Market St',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
    expectedTotal: 0,
    checkoutId: randomUUID(),
  }
  const errorsFor = (overrides: Record<string, unknown>) => {
    const parsed = parseCheckout({ ...base, ...overrides })
    return parsed.success ? {} : parsed.fieldErrors
  }

  it.each([
    ['name', 'Claim your refund at scam-site.com'],
    ['name', 'Ada https://evil.example'],
    ['name', 'www.prize-winner.net'],
    ['name', 'mail me: someone@phish.ru'],
    ['addressLine1', 'Visit bit.ly/x or refunds.click now'],
    ['addressLine2', 'go to free-gift.shop'],
    ['city', 'login-secure.app'],
  ])('refuses a link in %s: %s', (field, value) => {
    expect(errorsFor({ [field]: value })[field as keyof ReturnType<typeof errorsFor>]).toMatch(
      /web addresses/,
    )
  })

  it.each([
    ['name', 'Ada\r\nBcc: victim@example.com'],
    ['name', 'Ada <b>Lovelace</b>'],
    ['name', 'Ada \u202Emoc.live\u202C'],
    ['addressLine1', '1 Market St\u0000'],
    ['city', 'San\tFrancisco'],
  ])('refuses special characters in %s', (field, value) => {
    expect(errorsFor({ [field]: value })[field as keyof ReturnType<typeof errorsFor>]).toMatch(
      /special characters/,
    )
  })

  it.each([
    "Seán O'Brien-Núñez",
    'J.R.R. Tolkien',
    'Dr. Ada K. Lovelace Jr.',
    '李小龍',
    'St. Louis Smith',
  ])('accepts ordinary names: %s', (name) => {
    expect(errorsFor({ name })).toEqual({})
  })

  it('accepts ordinary addresses', () => {
    expect(
      errorsFor({ addressLine1: '1600 Amphitheatre Pkwy.', addressLine2: 'Apt. 4B, c/o Lee' }),
    ).toEqual({})
  })

  it('keeps line breaks in the note but strips other control characters', () => {
    const parsed = parseCheckout({ ...base, note: 'Gate code 12\r\nRing twice\u0007\u202E' })
    expect(parsed.success && parsed.data.note).toBe('Gate code 12\nRing twice')
  })
})

// -----------------------------------------------------------------------------
// 5. Stripe webhook
// -----------------------------------------------------------------------------

describe('Stripe webhook hardening', () => {
  beforeAll(() => {
    process.env.STRIPE_SECRET_KEY = FAKE_SECRET_KEY
    process.env.STRIPE_WEBHOOKS_SIGNING_SECRET = FAKE_WEBHOOK_SECRET
    setStripeForTests(createFakeStripe().stripe)
  })
  afterAll(() => setStripeForTests(null))

  const post = (init: { headers?: Record<string, string>; body?: BodyInit }) =>
    webhook(
      new Request('https://shop.test/api/stripe/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...init.headers },
        body: init.body,
        // Node needs this for streamed (ReadableStream) bodies.
        ...(init.body instanceof ReadableStream && { duplex: 'half' }),
      } as RequestInit),
    )

  it('refuses a request without a Stripe-Signature header before reading it', async () => {
    let pulled = false
    // highWaterMark 0: the stream only produces data when someone reads it.
    const body = new ReadableStream(
      {
        pull(controller) {
          pulled = true
          controller.enqueue(new TextEncoder().encode('{}'))
          controller.close()
        },
      },
      { highWaterMark: 0 },
    )
    const response = await post({ body })
    expect(response.status).toBe(400)
    expect(pulled).toBe(false)
  })

  it('refuses a body over 1 MB, by declared size or as it streams', async () => {
    const big = 'x'.repeat(1024 * 1024 + 1)
    expect((await post({ headers: { 'stripe-signature': 't=1,v1=x' }, body: big })).status).toBe(
      413,
    )

    // No (or a false) Content-Length: the cap applies while reading.
    let sent = 0
    const endless = new ReadableStream({
      pull(controller) {
        sent += 64 * 1024
        controller.enqueue(new Uint8Array(64 * 1024))
      },
    })
    const response = await post({ headers: { 'stripe-signature': 't=1,v1=x' }, body: endless })
    expect(response.status).toBe(413)
    // Stopped soon after the limit instead of reading forever.
    expect(sent).toBeLessThan(2 * 1024 * 1024)
  })

  it('refuses a correctly signed event that is more than 5 minutes old (replay)', async () => {
    const stripe = createFakeStripe().stripe
    const body = JSON.stringify({ id: 'evt_old', object: 'event', type: 'ping', data: {} })
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: FAKE_WEBHOOK_SECRET,
      timestamp: Math.floor(Date.now() / 1000) - 10 * 60,
    })
    expect((await post({ headers: { 'stripe-signature': signature }, body })).status).toBe(400)
  })

  it('still accepts a fresh, correctly signed event', async () => {
    const fake = createFakeStripe()
    const { body, signature } = fake.signedEvent('customer.created', {})
    const response = await post({ headers: { 'stripe-signature': signature }, body })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: 'ignored' })
  })
})
