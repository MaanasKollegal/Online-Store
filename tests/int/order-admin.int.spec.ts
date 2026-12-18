/**
 * What the owner can and can't do to an order after it's placed, checked
 * with the same access rules as the admin panel and REST API
 * (`overrideAccess: false` + `user`).
 *
 * The owner manages status, payment and tracking. Everything the customer
 * was charged (items, prices, totals) and everything the system keeps
 * (number, history, paid date, stock flag) is locked.
 */
import { randomUUID } from 'node:crypto'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import type { Order, User } from '@/payload-types'
import { placeOrder } from '@/lib/orders/placeOrder'

let payload: Payload
let admin: User
let customer: User
let order: Order
let productId: number

beforeAll(async () => {
  payload = await getPayload({ config })
  await payload.delete({ collection: 'orders', where: { id: { exists: true } } })
  await payload.delete({ collection: 'delivery-methods', where: { id: { exists: true } } })

  // Admin first: the very first account is always made an admin.
  admin = await payload.create({
    collection: 'users',
    data: { email: `owner-${randomUUID()}@example.com`, password: 'pw-test-1', roles: ['admin'] },
  })
  customer = await payload.create({
    collection: 'users',
    data: {
      email: `shopper-${randomUUID()}@example.com`,
      password: 'pw-test-1',
      roles: ['customer'],
    },
  })

  const category = await payload.create({
    collection: 'categories',
    data: { title: 'Admin test', slug: `admin-test-${randomUUID().slice(0, 6)}`, visible: true },
  })
  const product = await payload.create({
    collection: 'products',
    data: {
      _status: 'published',
      title: 'Mango Hot Sauce',
      slug: `mango-hot-sauce-${randomUUID().slice(0, 6)}`,
      category: category.id,
      priceInUSDEnabled: true,
      priceInUSD: 1100,
      inventory: 10,
    } as never,
  })
  productId = product.id
  const pickup = await payload.create({
    collection: 'delivery-methods',
    data: { name: 'Pickup', type: 'pickup', fee: 0, pickupInstructions: 'Ring the bell.' },
  })
  await payload.updateGlobal({
    slug: 'checkout-settings',
    data: { acceptingOrders: true, maxQuantityPerItem: 10, firstOrderNumber: 1001 },
  })

  const result = await placeOrder(payload, {
    cart: [{ productId, quantity: 2 }],
    form: {
      email: 'buyer@example.com',
      name: 'Grace Hopper',
      phone: '415-555-0100',
      deliveryMethod: pickup.id,
      note: 'Please wrap it.',
      expectedTotal: 2200,
      checkoutId: randomUUID(),
    },
  })
  if (!result.ok) throw new Error(result.message)
  order = result.order
})

/** Update the order as the logged-in admin, through the access rules. */
const adminUpdate = (data: Record<string, unknown>) =>
  payload.update({
    collection: 'orders',
    id: order.id,
    data: data as never,
    overrideAccess: false,
    user: admin,
  })

describe('owner managing an order', () => {
  it('can move the order along and records who did it', async () => {
    const updated = await adminUpdate({ status: 'processing' })
    expect(updated.status).toBe('processing')
    const last = updated.statusHistory?.at(-1)
    expect(last).toMatchObject({ status: 'processing', changedBy: admin.email })
    expect(last?.note).toContain('New → Preparing')
  })

  it('stamps the payment date once when marked paid', async () => {
    const paid = await adminUpdate({ paymentStatus: 'paid' })
    expect(paid.paymentStatus).toBe('paid')
    expect(paid.paidAt).toBeTruthy()
    expect(paid.statusHistory?.at(-1)?.note).toContain('Not paid yet → Paid')

    // Saving again (for example to add tracking) keeps the first date.
    const again = await adminUpdate({ trackingNumber: '1Z999' })
    expect(again.paidAt).toBe(paid.paidAt)
    expect(again.trackingNumber).toBe('1Z999')
  })

  it("can't change what the customer was charged", async () => {
    const before = await payload.findByID({ collection: 'orders', id: order.id })
    const after = await adminUpdate({
      amount: 1,
      subtotal: 1,
      deliveryFee: 0,
      items: [{ product: productId, quantity: 99, title: 'Free stuff', unitPrice: 0 }],
    })
    expect(after.amount).toBe(before.amount)
    expect(after.subtotal).toBe(before.subtotal)
    expect(after.items?.map((i) => [i.quantity, i.title, i.unitPrice])).toEqual(
      before.items?.map((i) => [i.quantity, i.title, i.unitPrice]),
    )
  })

  it("can't rewrite the order number, history, paid date, stock flag or customer note", async () => {
    const before = await payload.findByID({ collection: 'orders', id: order.id })
    const after = await adminUpdate({
      orderNumber: 1,
      statusHistory: [],
      paidAt: '2000-01-01T00:00:00.000Z',
      stockReserved: false,
      customerNote: 'edited',
      paymentMethod: 'stripe',
    })
    expect(after.orderNumber).toBe(before.orderNumber)
    expect(after.statusHistory?.length).toBe(before.statusHistory?.length)
    expect(after.paidAt).toBe(before.paidAt)
    expect(after.stockReserved).toBe(true)
    expect(after.customerNote).toBe('Please wrap it.')
    expect(after.paymentMethod).toBe('manual')
  })

  it('needs a full https link for tracking', async () => {
    await expect(adminUpdate({ trackingUrl: 'ups.com/track' })).rejects.toThrow()
    const ok = await adminUpdate({ trackingUrl: 'https://www.ups.com/track?tracknum=1Z999' })
    expect(ok.trackingUrl).toContain('https://')
  })

  it('shows the admin the private link token (for the copy-link button)', async () => {
    const asAdmin = await payload.findByID({
      collection: 'orders',
      id: order.id,
      overrideAccess: false,
      user: admin,
    })
    expect(asAdmin.accessToken).toBe(order.accessToken)
  })

  it('cancelling puts the stock back', async () => {
    const stock = async () =>
      (await payload.findByID({ collection: 'products', id: productId, depth: 0 })).inventory
    expect(await stock()).toBe(8)
    const cancelled = await adminUpdate({ status: 'cancelled' })
    expect(cancelled.stockReserved).toBe(false)
    expect(await stock()).toBe(10)
  })
})

describe('who can see orders', () => {
  it('hides orders from customers with an account', async () => {
    await expect(
      payload.findByID({
        collection: 'orders',
        id: order.id,
        overrideAccess: false,
        user: customer,
      }),
    ).rejects.toThrow()
  })

  it("doesn't let customers change an order", async () => {
    await expect(
      payload.update({
        collection: 'orders',
        id: order.id,
        data: { status: 'completed' },
        overrideAccess: false,
        user: customer,
      }),
    ).rejects.toThrow()
  })
})

describe('checkout settings', () => {
  // The checkout, order pages and emails read these settings on the server
  // with the Local API (access rules skipped). The REST API keeps them
  // admin-only because they include the owner's private alert email
  // (see tests/int/admin-security.int.spec.ts and docs/SECURITY-ADMIN.md).
  it('are readable by the server but not by visitors through the API', async () => {
    const settings = await payload.findGlobal({ slug: 'checkout-settings' })
    expect(settings.paymentInstructions).toBeTruthy()
    await expect(
      payload.findGlobal({ slug: 'checkout-settings', overrideAccess: false }),
    ).rejects.toThrow()
  })

  it('can only be changed by an admin', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'checkout-settings',
        data: { acceptingOrders: false },
        overrideAccess: false,
        user: customer,
      }),
    ).rejects.toThrow()
    const updated = await payload.updateGlobal({
      slug: 'checkout-settings',
      data: { maxQuantityPerItem: 12 },
      overrideAccess: false,
      user: admin,
    })
    expect(updated.maxQuantityPerItem).toBe(12)
  })
})
