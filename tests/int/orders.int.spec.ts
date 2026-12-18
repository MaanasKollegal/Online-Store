/**
 * The order service (src/lib/orders/placeOrder.ts) against a real database.
 *
 * Each test builds a small catalog and delivery options, then places orders
 * the way the checkout's server action does: a bag (cart lines) plus the
 * submitted form fields.
 */
import { randomUUID } from 'node:crypto'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { DeliveryMethod, Product } from '@/payload-types'
import { serializeCart } from '@/lib/cart/cart'
import { placeOrder } from '@/lib/orders/placeOrder'

let payload: Payload
let categoryId: number
let shipping: DeliveryMethod
let dropoff: DeliveryMethod
let pickup: DeliveryMethod

const makeProduct = (
  title: string,
  priceInUSD: number,
  inventory: number,
  extra: Partial<Product> = {},
) =>
  payload.create({
    collection: 'products',
    data: {
      _status: 'published',
      title,
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-${randomUUID().slice(0, 6)}`,
      category: categoryId,
      priceInUSDEnabled: true,
      priceInUSD,
      inventory,
      ...extra,
    } as never,
  })

const stockOf = async (id: number) =>
  (await payload.findByID({ collection: 'products', id, depth: 0 })).inventory

/** A valid form for California shipping; override any field per test. */
const form = (overrides: Record<string, unknown> = {}) => ({
  email: 'Shopper@Example.com',
  name: 'Ada Lovelace',
  phone: '(415) 555-0123',
  deliveryMethod: shipping.id,
  addressLine1: '1 Market St',
  city: 'San Francisco',
  state: 'CA',
  postalCode: '94105',
  expectedTotal: 0,
  checkoutId: randomUUID(),
  ...overrides,
})

const pickupForm = (expectedTotal: number, checkoutId = randomUUID()) => {
  const submitted = new FormData()
  for (const [field, value] of Object.entries(
    form({ deliveryMethod: pickup.id, expectedTotal, checkoutId }),
  )) {
    submitted.set(field, String(value))
  }
  return submitted
}

beforeAll(async () => {
  payload = await getPayload({ config })
  await payload.delete({ collection: 'orders', where: { id: { exists: true } } })
  await payload.delete({ collection: 'delivery-methods', where: { id: { exists: true } } })
  await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
  await payload.delete({ collection: 'categories', where: { id: { exists: true } } })

  const category = await payload.create({
    collection: 'categories',
    data: { title: 'Order test collection', slug: 'order-test', visible: true },
  })
  categoryId = category.id

  shipping = await payload.create({
    collection: 'delivery-methods',
    data: {
      name: 'California shipping',
      type: 'shipping',
      fee: 800,
      freeOver: 7500,
      allowedStates: ['CA'],
    },
  })
  dropoff = await payload.create({
    collection: 'delivery-methods',
    data: {
      name: 'Local drop-off',
      type: 'local_delivery',
      fee: 500,
      allowedStates: ['CA'],
      allowedZipCodes: '941*',
    },
  })
  pickup = await payload.create({
    collection: 'delivery-methods',
    data: { name: 'Pickup', type: 'pickup', fee: 0, pickupInstructions: 'Ring the bell.' },
  })
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: { acceptingOrders: true, maxQuantityPerItem: 10, firstOrderNumber: 1001 },
  })
})

describe('placeOrder', () => {
  let sauce: Product
  let dress: Product

  beforeEach(async () => {
    sauce = await makeProduct('Chili Crisp', 1200, 5)
    dress = await makeProduct('Linen Dress', 6800, 2)
  })

  it('creates an order with server-side prices, a number, a token and reserved stock', async () => {
    const result = await placeOrder(payload, {
      cart: [
        { productId: sauce.id, quantity: 2 },
        { productId: dress.id, quantity: 1 },
      ],
      // 2 × $12 + $68 = $92 → over $75, so shipping is free.
      form: form({ expectedTotal: 9200 }),
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const { order } = result
    expect(order.orderNumber).toBeGreaterThanOrEqual(1001)
    expect(order.accessToken).toMatch(/^[\w-]{43}$/)
    expect(order.subtotal).toBe(9200)
    expect(order.deliveryFee).toBe(0)
    expect(order.amount).toBe(9200)
    expect(order.customerEmail).toBe('shopper@example.com')
    expect(order.customerPhone).toBe('4155550123')
    expect(order.items?.map((i) => [i.title, i.quantity, i.unitPrice, i.lineTotal])).toEqual([
      ['Chili Crisp', 2, 1200, 2400],
      ['Linen Dress', 1, 6800, 6800],
    ])
    expect(order.status).toBe('pending')
    expect(order.paymentStatus).toBe('unpaid')
    expect(order.stockReserved).toBe(true)
    expect(order.shippingAddress?.state).toBe('CA')
    expect(order.statusHistory).toHaveLength(1)
    expect(result.payment).toEqual({ kind: 'none' })

    expect(await stockOf(sauce.id)).toBe(3)
    expect(await stockOf(dress.id)).toBe(1)
  })

  it('numbers orders one after another', async () => {
    const first = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 1200 }),
    })
    const second = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 1200 }),
    })
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(second.order.orderNumber).toBe(first.order.orderNumber + 1)
  })

  it('returns the same order when the same checkout is submitted twice', async () => {
    const checkoutId = randomUUID()
    const args = {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 1200, checkoutId }),
    }
    const first = await placeOrder(payload, args)
    const again = await placeOrder(payload, args)
    expect(first.ok && again.ok).toBe(true)
    if (!first.ok || !again.ok) return
    expect(again.order.id).toBe(first.order.id)
    expect(await stockOf(sauce.id)).toBe(4) // deducted once
  })

  it('validates a delivery review without creating an order or reserving stock', async () => {
    const cart = [{ productId: sauce.id, quantity: 1 }]
    const checkoutId = randomUUID()
    const preview = { cart, reviewOnly: true, form: form({ checkoutId, expectedTotal: 2000 }) }
    expect(
      await placeOrder(payload, { ...preview, form: { ...preview.form, state: 'OR' } }),
    ).toMatchObject({
      ok: false,
      code: 'invalid',
      fieldErrors: { deliveryMethod: expect.stringContaining('CA') },
    })
    expect(await placeOrder(payload, preview)).toMatchObject({ ok: false, code: 'review' })
    expect(await stockOf(sauce.id)).toBe(5)
    expect(
      (await payload.count({ collection: 'orders', where: { checkoutId: { equals: checkoutId } } }))
        .totalDocs,
    ).toBe(0)
    // A price change after review must still block the final order.
    await payload.update({ collection: 'products', id: sauce.id, data: { priceInUSD: 1500 } })
    expect(await placeOrder(payload, { cart, form: preview.form })).toMatchObject({
      ok: false,
      code: 'total_changed',
    })
    expect(await stockOf(sauce.id)).toBe(5)
  })

  it('refuses a different bag even when the replacement costs exactly the same', async () => {
    const replacement = await makeProduct('Other sauce', 2400, 4)
    const checkoutId = randomUUID()
    const submitted = pickupForm(2400, checkoutId)
    submitted.set('expectedCart', serializeCart([{ productId: sauce.id, quantity: 2 }]))
    const cart = [{ productId: replacement.id, quantity: 1 }]
    const result = await placeOrder(payload, { cart, form: submitted })
    expect(result).toMatchObject({ ok: false, code: 'cart_changed' })
    expect(await stockOf(sauce.id)).toBe(5)
    expect(await stockOf(replacement.id)).toBe(4)
    expect(
      (await payload.count({ collection: 'orders', where: { checkoutId: { equals: checkoutId } } }))
        .totalDocs,
    ).toBe(0)
  })

  it('requires a browser snapshot on first submit and preserves a new bag on replay', async () => {
    const cart = [{ productId: sauce.id, quantity: 1 }]
    const submitted = pickupForm(1200)
    expect(await placeOrder(payload, { cart, form: submitted })).toMatchObject({
      ok: false,
      code: 'cart_changed',
    })
    submitted.set('expectedCart', serializeCart(cart))
    const first = await placeOrder(payload, { cart, form: submitted })
    if (!first.ok) throw new Error(first.message)
    expect(first.created).toBe(true)
    const retry = await placeOrder(payload, {
      cart: [{ productId: dress.id, quantity: 1 }],
      form: submitted,
    })
    expect(retry).toMatchObject({ ok: true, created: false, order: { id: first.order.id } })
    expect(await stockOf(sauce.id)).toBe(4)
    expect(await stockOf(dress.id)).toBe(2)
  })

  it('charges the delivery fee under the free-delivery threshold', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ expectedTotal: 1200 + 800 }),
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.order.deliveryFee).toBe(800)
  })

  it('refuses when the total differs from what the customer saw', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ expectedTotal: 1 }),
    })
    expect(result).toMatchObject({ ok: false, code: 'total_changed' })
    expect(await stockOf(sauce.id)).toBe(5)
  })

  it('refuses shipping outside the allowed states', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ state: 'NV', city: 'Reno', postalCode: '89501', expectedTotal: 2000 }),
    })
    expect(result).toMatchObject({ ok: false, code: 'invalid' })
    if (!result.ok) expect(result.fieldErrors?.deliveryMethod).toMatch(/CA/)
  })

  it('refuses local drop-off outside the ZIP area, and accepts inside it', async () => {
    const outside = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: dropoff.id, postalCode: '90001', expectedTotal: 1700 }),
    })
    expect(outside).toMatchObject({ ok: false, code: 'invalid' })

    const inside = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: dropoff.id, postalCode: '94110', expectedTotal: 1700 }),
    })
    expect(inside.ok).toBe(true)
  })

  it('needs an address for shipping but not for pickup', async () => {
    const noAddress = { addressLine1: '', city: '', state: '', postalCode: '' }
    const shipped = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ ...noAddress, expectedTotal: 2000 }),
    })
    expect(shipped).toMatchObject({ ok: false, code: 'invalid' })
    if (!shipped.ok)
      expect(Object.keys(shipped.fieldErrors ?? {})).toEqual(
        expect.arrayContaining(['addressLine1', 'city', 'state', 'postalCode']),
      )

    const picked = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ ...noAddress, deliveryMethod: pickup.id, expectedTotal: 1200 }),
    })
    expect(picked.ok).toBe(true)
    if (picked.ok) {
      expect(picked.order.delivery?.pickupInstructions).toBe('Ring the bell.')
      expect(picked.order.shippingAddress?.addressLine1 ?? null).toBeNull()
    }
  })

  it('refuses a bag that asks for more than is in stock', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: dress.id, quantity: 3 }],
      form: form({ expectedTotal: 6800 * 3 }),
    })
    expect(result).toMatchObject({ ok: false, code: 'cart_changed' })
    expect(await stockOf(dress.id)).toBe(2)
  })

  it('refuses unpublished products', async () => {
    const draft = await makeProduct('Secret Sauce', 1000, 5, { _status: 'draft' })
    const result = await placeOrder(payload, {
      cart: [{ productId: draft.id, quantity: 1 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 1000 }),
    })
    expect(result).toMatchObject({ ok: false, code: 'empty_cart' })
  })

  it('refuses while orders are paused', async () => {
    await payload.updateGlobal({ slug: 'checkout-settings', data: { acceptingOrders: false } })
    const result = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 1 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 1200 }),
    })
    await payload.updateGlobal({ slug: 'checkout-settings', data: { acceptingOrders: true } })
    expect(result).toMatchObject({ ok: false, code: 'paused' })
  })

  it('puts stock back once when an order is cancelled', async () => {
    const result = await placeOrder(payload, {
      cart: [{ productId: sauce.id, quantity: 2 }],
      form: form({ deliveryMethod: pickup.id, expectedTotal: 2400 }),
    })
    if (!result.ok) throw new Error(result.message)
    expect(await stockOf(sauce.id)).toBe(3)

    const cancelled = await payload.update({
      collection: 'orders',
      id: result.order.id,
      data: { status: 'cancelled' },
    })
    expect(cancelled.stockReserved).toBe(false)
    expect(await stockOf(sauce.id)).toBe(5)

    // Moving on to Refunded must not restock a second time.
    await payload.update({
      collection: 'orders',
      id: result.order.id,
      data: { status: 'refunded' },
    })
    expect(await stockOf(sauce.id)).toBe(5)

    const history = (await payload.findByID({ collection: 'orders', id: result.order.id }))
      .statusHistory
    expect(history?.map((h) => h.status)).toEqual(['pending', 'cancelled', 'refunded'])
  })
})

describe('order access', () => {
  it('hides orders from visitors through the API', async () => {
    await expect(payload.find({ collection: 'orders', overrideAccess: false })).rejects.toThrow()
  })

  it('stops anyone creating orders through the API, even admins', async () => {
    const admin = await payload.create({
      collection: 'users',
      data: {
        email: `orders-admin-${randomUUID()}@example.com`,
        password: 'pw-test-1',
        roles: ['admin'],
      },
    })
    await expect(
      payload.create({
        collection: 'orders',
        overrideAccess: false,
        user: admin,
        data: { customerEmail: 'x@example.com', customerName: 'X' } as never,
      }),
    ).rejects.toThrow()
  })

  it('shows only active delivery options to visitors', async () => {
    await payload.update({ collection: 'delivery-methods', id: pickup.id, data: { active: false } })
    const { docs } = await payload.find({ collection: 'delivery-methods', overrideAccess: false })
    await payload.update({ collection: 'delivery-methods', id: pickup.id, data: { active: true } })
    expect(docs.map((d) => d.name)).not.toContain('Pickup')
    expect(docs.map((d) => d.name)).toContain('California shipping')
  })
})
