/**
 * Fill an empty store with sample collections, products, photos, delivery
 * options and a few orders.
 *
 *   npm run seed          adds sample data; refuses if the catalog isn't empty
 *   npm run seed:reset    DELETES every order, delivery option, product,
 *                         collection and photo first
 *
 * Runs through `payload run`, which loads .env and this project's
 * payload.config.ts, then executes this file with the Local API. No web server
 * is needed (stop `npm run dev` first if SQLite reports the database is busy).
 *
 * Optional: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env to also create
 * an admin login. Otherwise create the first account at /admin.
 */
import { randomUUID } from 'node:crypto'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'

import type { DeliveryMethod, Order, User } from '@/payload-types'
import { checkPassword } from '@/lib/auth/passwordPolicy'
import { loadPricedCart } from '@/lib/cart/load'
import { deliveryFee } from '@/lib/delivery'
import { calculateTax, placeOrder } from '@/lib/orders/placeOrder'

import {
  categories,
  checkoutSettings,
  deliveryMethods,
  products,
  sampleOrders,
  siteSettings,
  type SampleOrder,
} from './data'
import { placeholderPhoto, type Motif } from './images'

const RESET = process.env.SEED_RESET === 'true'

/** Upload one generated photo into the Media collection (sizes are made on upload). */
async function uploadPhoto(
  payload: Payload,
  { motif, background, ink }: { motif: Motif; background: string; ink: string },
  alt: string,
  fileName: string,
  variant = 0,
) {
  const data = await placeholderPhoto(motif, background, ink, variant)
  return payload.create({
    collection: 'media',
    data: { alt },
    file: { data, mimetype: 'image/png', name: `${fileName}.png`, size: data.length },
  })
}

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

async function deleteCatalog(payload: Payload) {
  // Order matters: orders point at products and delivery options, and
  // products point at collections and photos, so each goes before what it
  // points at. (Deleting orders does not touch stock; the products are
  // deleted next anyway.)
  await payload.delete({ collection: 'orders', where: { id: { exists: true } } })
  await payload.delete({ collection: 'delivery-methods', where: { id: { exists: true } } })
  // `trash: true` also removes products sitting in the admin's Trash.
  await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
  await payload.delete({ collection: 'categories', where: { id: { exists: true } } })
  // Deleting a Media document also deletes its files from the /media folder.
  await payload.delete({ collection: 'media', where: { id: { exists: true } } })
}

async function ensureAdmin(payload: Payload) {
  const email = process.env.SEED_ADMIN_EMAIL
  const password = process.env.SEED_ADMIN_PASSWORD
  if (!email || !password) {
    payload.logger.info(
      'No SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD set: create your admin account at /admin.',
    )
    return
  }
  const existing = await payload.count({ collection: 'users', where: { email: { equals: email } } })
  if (existing.totalDocs > 0) {
    payload.logger.info(`Admin ${email} already exists, leaving it unchanged.`)
    return
  }
  // The seed uses the Local API, which the password rules on the Users
  // collection skip (see src/lib/auth/hooks.ts), so check here: this is the
  // store owner's real login. Skips the admin and carries on with the rest.
  const passwordProblem = checkPassword(password, { email })
  if (passwordProblem) {
    payload.logger.error(
      `Not creating admin ${email}: SEED_ADMIN_PASSWORD is too weak. ${passwordProblem} Change it in .env and run the seed again.`,
    )
    return
  }
  await payload.create({
    collection: 'users',
    data: { email, password, name: 'Store admin', roles: ['admin'] },
  })
  payload.logger.info(`Created admin login ${email}.`)
}

async function seed() {
  const payload = await getPayload({ config })

  const [productCount, categoryCount] = await Promise.all([
    payload.count({ collection: 'products', trash: true }),
    payload.count({ collection: 'categories' }),
  ])
  const hasCatalog = productCount.totalDocs + categoryCount.totalDocs > 0

  if (hasCatalog && !RESET) {
    payload.logger.error(
      'The store already has products or collections, so nothing was added. ' +
        'Run `npm run seed:reset` to DELETE them and start over with sample data.',
    )
    process.exit(1)
  }
  if (hasCatalog) {
    payload.logger.warn(
      'SEED_RESET: deleting all orders, delivery options, products, collections and photos...',
    )
    await deleteCatalog(payload)
  }

  await ensureAdmin(payload)

  // ---- Collections, each with a cover photo ----
  const categoryIds = new Map<string, number>()
  for (const category of categories) {
    const cover = await uploadPhoto(
      payload,
      { motif: category.motif, ...category.colors },
      `${category.title} collection`,
      `collection-${category.key}`,
    )
    const doc = await payload.create({
      collection: 'categories',
      data: {
        title: category.title,
        slug: slugify(category.title),
        tagline: category.tagline,
        description: category.description,
        sortOrder: category.sortOrder,
        image: cover.id,
        visible: true,
      },
    })
    categoryIds.set(category.key, doc.id)
  }

  // ---- Products, each with 1-2 photos ----
  const productIds = new Map<string, number>() // title → id, for the sample orders
  for (const product of products) {
    const gallery = []
    for (const [index, photo] of product.photos.entries()) {
      const media = await uploadPhoto(
        payload,
        photo,
        `${product.title}, photo ${index + 1}`,
        `${slugify(product.title)}-${index + 1}`,
        index,
      )
      gallery.push({ image: media.id })
    }

    const categoryId = categoryIds.get(product.category)
    if (!categoryId)
      throw new Error(`Unknown collection "${product.category}" for ${product.title}`)

    const created = await payload.create({
      collection: 'products',
      data: {
        // Products have drafts enabled: `_status` decides whether shoppers can see it.
        _status: product.draft ? 'draft' : 'published',
        title: product.title,
        slug: slugify(product.title),
        category: categoryId,
        priceInUSDEnabled: true,
        priceInUSD: product.priceInUSD,
        compareAtPriceInUSD: product.compareAtPriceInUSD,
        inventory: product.inventory,
        featured: Boolean(product.featured),
        shortDescription: product.shortDescription,
        description: product.description,
        gallery,
      },
    })
    productIds.set(product.title, created.id)
  }

  // ---- Site settings (store name, home page text, contact details) ----
  await payload.updateGlobal({ slug: 'site-settings', data: siteSettings })

  // ---- Delivery options and checkout settings (Phase 2) ----
  const methods = new Map<string, DeliveryMethod>()
  for (const method of deliveryMethods) {
    methods.set(method.name, await payload.create({ collection: 'delivery-methods', data: method }))
  }
  await payload.updateGlobal({ slug: 'checkout-settings', data: checkoutSettings })

  // ---- Sample orders ----
  for (const sample of sampleOrders) {
    await placeSampleOrder(payload, sample, productIds, methods)
  }

  const published = products.filter((p) => !p.draft).length
  payload.logger.info(
    `Done: ${categories.length} collections, ${published} published products and ${products.length - published} draft, ` +
      `${deliveryMethods.length} delivery options and ${sampleOrders.length} sample orders. ` +
      'Start the site with `npm run dev` and open http://localhost:3000',
  )
}

/**
 * Place one sample order through the real checkout code, then move it along
 * (paid, preparing, shipped, cancelled) the way the owner would in the admin.
 *
 * placeOrder() refuses an order whose total differs from the one the shopper
 * saw (`expectedTotal`), so we compute that total first with the same pricing
 * functions the checkout page uses.
 */
async function placeSampleOrder(
  payload: Payload,
  sample: SampleOrder,
  productIds: Map<string, number>,
  methods: Map<string, DeliveryMethod>,
) {
  const method = methods.get(sample.delivery)
  if (!method) throw new Error(`Unknown delivery option "${sample.delivery}" in a sample order`)

  const cart = sample.items.map(({ title, quantity }) => {
    const productId = productIds.get(title)
    if (!productId) throw new Error(`Unknown product "${title}" in a sample order`)
    return { productId, quantity }
  })

  const priced = await loadPricedCart(payload, cart, {
    maxQuantityPerItem: checkoutSettings.maxQuantityPerItem,
  })
  const fee = deliveryFee(method, priced.subtotal)
  const expectedTotal =
    priced.subtotal + fee + calculateTax({ subtotal: priced.subtotal, deliveryFee: fee })

  const result = await placeOrder(payload, {
    cart,
    form: {
      email: sample.customer.email,
      name: sample.customer.name,
      phone: sample.customer.phone,
      note: sample.customer.note,
      deliveryMethod: method.id,
      ...sample.address,
      expectedTotal,
      checkoutId: randomUUID(),
    },
  })
  if (!result.ok) {
    throw new Error(`Sample order for ${sample.customer.name} failed: ${result.message}`)
  }

  // Later changes are recorded in the order's history as made by the seeded
  // admin, if there is one (otherwise as "System").
  const admin = await findAdmin(payload)
  const update = (data: Partial<Order>) =>
    payload.update({ collection: 'orders', id: result.order.id, data, user: admin ?? undefined })

  switch (sample.stage) {
    case 'new':
      break
    case 'preparing':
      await update({ paymentStatus: 'paid' })
      await update({ status: 'processing' })
      break
    case 'shipped':
      await update({ paymentStatus: 'paid' })
      await update({ status: 'processing' })
      await update({
        status: 'shipped',
        // Made-up tracking number; USPS's tracking page accepts any number in the URL.
        trackingNumber: '9400 1000 0000 0000 0000 00',
        trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000',
      })
      break
    case 'cancelled':
      // Cancelling puts the items back in stock (see Orders/hooks.ts).
      await update({ status: 'cancelled', internalNotes: 'Customer asked to cancel by text.' })
      break
  }
}

/** The first admin account, if any (seeded via SEED_ADMIN_EMAIL or created at /admin). */
async function findAdmin(payload: Payload): Promise<User | null> {
  const { docs } = await payload.find({
    collection: 'users',
    where: { roles: { contains: 'admin' } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  return docs[0] ?? null
}

// Top-level await matters: `payload run` imports this file, waits for the
// import to finish, then exits the process. A floating promise would be cut off.
// Errors propagate to `payload run`, which prints them and exits with code 1.
await seed()
