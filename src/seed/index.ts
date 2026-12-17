/**
 * Fill an empty store with sample collections, products and photos, plus the
 * starter info pages (Delivery, Returns, FAQ, Contact, Privacy, Terms).
 *
 *   npm run seed          adds sample data; refuses if the catalog isn't empty
 *   npm run seed:reset    DELETES every product, collection and photo first
 *                         (info pages are NEVER deleted, see below)
 *   npm run seed:pages    adds only the missing starter pages, on any store
 *                         (src/seed/pages-cli.ts)
 *
 * `seed` and `seed:reset` also overwrite Site settings (store name, home page
 * text, contact details) with the sample values from data.ts.
 *
 * Info pages are treated differently from the catalog on purpose. Sample
 * products are throwaway and get replaced wholesale. The pages hold the
 * owner's own wording (their delivery days, return window, privacy policy),
 * which exists nowhere else, so no seed command deletes or overwrites them:
 * a starter page is only created when no page with its slug exists
 * (src/seed/seedPages.ts). To get one page's starter text back, delete that
 * page in the admin and run `npm run seed:pages`.
 *
 * Runs through `payload run`, which loads .env and this project's
 * payload.config.ts, then executes this file with the Local API. No web server
 * is needed (stop `npm run dev` first if SQLite reports the database is busy).
 *
 * Optional: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env to also create
 * an admin login. Otherwise create the first account at /admin.
 */
import config from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { categories, products, siteSettings } from './data'
import { placeholderPhoto, type Motif } from './images'
import { logSeedPagesResult, seedPages } from './seedPages'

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

/**
 * Delete the sample catalog before a reset.
 *
 * Deliberately leaves out `pages` (and contact-form messages and users):
 * `seed:reset` is for starting the catalog over, not for wiping the owner's
 * written policies. Pages are only ever added, by seedPages.
 */
async function deleteCatalog(payload: Payload) {
  // Order matters: products point at collections and photos, so they go first.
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
        'To add only the starter info pages (Delivery, Returns, FAQ, ...), run `npm run seed:pages`. ' +
        'Run `npm run seed:reset` to DELETE the products and collections and start over with sample data ' +
        '(info pages are kept).',
    )
    process.exit(1)
  }
  if (hasCatalog) {
    payload.logger.warn(
      'SEED_RESET: deleting all products, collections and photos (info pages are kept)...',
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

    await payload.create({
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
  }

  // ---- Site settings (store name, home page text, contact details) ----
  await payload.updateGlobal({ slug: 'site-settings', data: siteSettings })

  // ---- Starter info pages ----
  // Runs after the catalog, so the sample products are in place even if this
  // step fails. Pages that already exist (e.g. kept through a `seed:reset`)
  // are skipped, never overwritten.
  const pagesResult = await seedPages(payload)
  logSeedPagesResult(payload, pagesResult)

  const published = products.filter((p) => !p.draft).length
  payload.logger.info(
    `Done: ${categories.length} collections, ${published} published products and ${products.length - published} draft, ` +
      `${pagesResult.created.length} new info page(s). ` +
      'Start the site with `npm run dev` and open http://localhost:3000',
  )
}

// Top-level await matters: `payload run` imports this file, waits for the
// import to finish, then exits the process. A floating promise would be cut off.
// Errors propagate to `payload run`, which prints them and exits with code 1.
await seed()
