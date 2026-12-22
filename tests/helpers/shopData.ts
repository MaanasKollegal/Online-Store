/**
 * Throwaway shop data for the cart, checkout and order e2e tests.
 *
 * The e2e tests run against your local database (the same one `npm run dev`
 * uses), so they can't assume which products or delivery options exist.
 * `createShopData()` adds a test collection with two
 * products (one in stock, one sold out) and a pickup option, all with a
 * unique suffix; `deleteShopData()` removes them again, together with any
 * orders the tests placed.
 *
 * Everything is created through Payload's Local API, the same way the seed
 * script works. Nothing here touches your real products or settings.
 */
import { randomUUID } from 'node:crypto'

import type { Payload } from 'payload'

import { getTestPayload } from './payload'

/** All orders placed by the e2e tests use this email, so cleanup can find them. */
export const E2E_EMAIL = 'e2e-shopper@example.com'

export type ShopData = {
  categoryId: number
  /** In stock (5), $12.00. */
  product: { id: number; slug: string; title: string }
  /** Inventory 0. */
  soldOut: { id: number; slug: string; title: string }
  /** Pickup, free, active. */
  pickup: { id: number; name: string }
}

async function payloadInstance(): Promise<Payload> {
  return getTestPayload()
}

/**
 * Removes test data left behind by an interrupted run (one whose cleanup
 * never ran), recognised by the "e2e-" slugs and "E2E pickup" names below.
 */
async function deleteLeftovers(payload: Payload): Promise<void> {
  await payload.delete({ collection: 'orders', where: { customerEmail: { equals: E2E_EMAIL } } })
  await payload.delete({
    collection: 'products',
    where: { slug: { like: 'e2e-' } },
    trash: true,
  })
  await payload.delete({ collection: 'delivery-methods', where: { name: { like: 'E2E pickup' } } })
  await payload.delete({ collection: 'categories', where: { slug: { like: 'e2e-' } } })
}

export async function createShopData(): Promise<ShopData> {
  const payload = await payloadInstance()
  await deleteLeftovers(payload)
  const suffix = randomUUID().slice(0, 8)

  const category = await payload.create({
    collection: 'categories',
    data: { title: `E2E collection ${suffix}`, slug: `e2e-${suffix}`, visible: true },
  })

  const makeProduct = (title: string, inventory: number) =>
    payload.create({
      collection: 'products',
      data: {
        _status: 'published',
        title,
        slug: `${title.toLowerCase().replace(/\W+/g, '-')}`,
        category: category.id,
        priceInUSDEnabled: true,
        priceInUSD: 1200,
        inventory,
      } as never,
    })

  const product = await makeProduct(`E2E Hot Sauce ${suffix}`, 5)
  const soldOut = await makeProduct(`E2E Sold Out Scarf ${suffix}`, 0)
  const pickup = await payload.create({
    collection: 'delivery-methods',
    data: {
      name: `E2E pickup ${suffix}`,
      type: 'pickup',
      fee: 0,
      pickupInstructions: 'E2E test pickup: ring the bell.',
      active: true,
      sortOrder: 0,
    },
  })

  return {
    categoryId: category.id,
    product: { id: product.id, slug: product.slug as string, title: product.title },
    soldOut: { id: soldOut.id, slug: soldOut.slug as string, title: soldOut.title },
    pickup: { id: pickup.id, name: pickup.name },
  }
}

/** Current stock of a product, read straight from the database. */
export async function stockOf(productId: number): Promise<number | null | undefined> {
  const payload = await payloadInstance()
  const product = await payload.findByID({ collection: 'products', id: productId, depth: 0 })
  return product.inventory
}

/** Whether the shop is taking orders (Checkout settings → Accepting orders). */
export async function acceptingOrders(): Promise<boolean> {
  const payload = await payloadInstance()
  const settings = await payload.findGlobal({ slug: 'checkout-settings' })
  return settings.acceptingOrders !== false
}

/** Checkout settings → How customers can pay. */
export type PaymentOptionsSetting = 'pay_later' | 'card' | 'card_or_pay_later'

/** Changes "How customers can pay" and returns the previous value, to restore it after. */
export async function setPaymentOptions(
  value: PaymentOptionsSetting,
): Promise<PaymentOptionsSetting> {
  const payload = await payloadInstance()
  const settings = await payload.findGlobal({ slug: 'checkout-settings' })
  await payload.updateGlobal({ slug: 'checkout-settings', data: { paymentOptions: value } })
  return settings.paymentOptions ?? 'pay_later'
}

export async function deleteShopData(data: ShopData | undefined): Promise<void> {
  const payload = await payloadInstance()
  // Orders first: they point at the products.
  await payload.delete({ collection: 'orders', where: { customerEmail: { equals: E2E_EMAIL } } })
  if (!data) return
  await payload.delete({
    collection: 'products',
    where: { id: { in: [data.product.id, data.soldOut.id] } },
    trash: true,
  })
  await payload.delete({
    collection: 'delivery-methods',
    where: { id: { equals: data.pickup.id } },
  })
  await payload.delete({ collection: 'categories', where: { id: { equals: data.categoryId } } })
}
