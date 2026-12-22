/**
 * The storefront's data access (src/lib/queries.ts) must only ever return
 * products a shopper may see: published, in a visible collection.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import {
  getCategoryBySlug,
  getHomeProducts,
  getPayloadClient,
  getProductBySlug,
  getProducts,
  getRelatedProducts,
  getVisibleCategories,
  searchProducts,
} from '@/lib/queries'

const ids: Record<string, number> = {}

beforeAll(async () => {
  const payload = await getPayloadClient()
  // Start from an empty catalog (this is the test database, never the store's).
  await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
  await payload.delete({ collection: 'categories', where: { id: { exists: true } } })

  const shown = await payload.create({
    collection: 'categories',
    data: { title: 'Sauces', slug: 'sauces', sortOrder: 2 },
  })
  const second = await payload.create({
    collection: 'categories',
    data: { title: 'Clothing', slug: 'clothing', sortOrder: 1 },
  })
  const hidden = await payload.create({
    collection: 'categories',
    data: { title: 'Winter', slug: 'winter', visible: false },
  })

  const product = async (
    slug: string,
    title: string,
    category: number,
    extra: Record<string, unknown> = {},
  ) => {
    const doc = await payload.create({
      collection: 'products',
      data: {
        title,
        slug,
        category,
        _status: 'published',
        priceInUSDEnabled: true,
        priceInUSD: 1000,
        inventory: 5,
        ...extra,
      },
    })
    ids[slug] = doc.id
  }

  await product('chili-crisp', 'Garlic Chili Crisp', shown.id, { priceInUSD: 1400 })
  await product('salsa', 'Smoky Salsa', shown.id, {
    priceInUSD: 900,
    shortDescription: 'Roasted chipotle',
  })
  await product('hot-sauce', 'Mango Hot Sauce', shown.id, { priceInUSD: 1100 })
  await product('scarf', 'Silk Scarf', second.id)
  await product('draft-sauce', 'Draft Chili Oil', shown.id, { _status: 'draft' })
  await product('wool-hat', 'Wool Chili Hat', hidden.id)
})

describe('collections', () => {
  it('lists visible collections in menu order', async () => {
    const categories = await getVisibleCategories()
    expect(categories.map((c) => c.slug)).toEqual(['clothing', 'sauces'])
  })

  it('treats hidden collections as missing', async () => {
    expect(await getCategoryBySlug('winter')).toBeNull()
    expect(await getCategoryBySlug('sauces')).not.toBeNull()
  })
})

describe('product lists', () => {
  it('leaves out drafts and products in hidden collections', async () => {
    const { docs } = await getProducts()
    const slugs = docs.map((p) => p.slug)
    expect(slugs).toHaveLength(4)
    expect(slugs).not.toContain('draft-sauce')
    expect(slugs).not.toContain('wool-hat')
  })

  it('filters by collection and sorts by price', async () => {
    const sauces = await getCategoryBySlug('sauces')
    const { docs } = await getProducts({ categoryId: sauces!.id, sort: 'price-asc' })
    expect(docs.map((p) => p.slug)).toEqual(['salsa', 'hot-sauce', 'chili-crisp'])
  })

  it('paginates', async () => {
    const page2 = await getProducts({ limit: 3, page: 2 })
    expect(page2.totalPages).toBe(2)
    expect(page2.docs).toHaveLength(1)
  })

  it('falls back to newest products when nothing is featured', async () => {
    const { products, isFallback } = await getHomeProducts()
    expect(isFallback).toBe(true)
    expect(products).toHaveLength(4)
  })

  it('shows featured products when there are some', async () => {
    const payload = await getPayloadClient()
    await payload.update({ collection: 'products', id: ids['scarf'], data: { featured: true } })
    const { products, isFallback } = await getHomeProducts()
    expect(isFallback).toBe(false)
    expect(products.map((p) => p.slug)).toEqual(['scarf'])
  })
})

describe('product page', () => {
  it('finds published products by slug', async () => {
    expect((await getProductBySlug('salsa'))?.title).toBe('Smoky Salsa')
  })

  it('hides drafts and products in hidden collections', async () => {
    expect(await getProductBySlug('draft-sauce')).toBeNull()
    expect(await getProductBySlug('wool-hat')).toBeNull()
  })

  it('suggests other products from the same collection', async () => {
    const salsa = await getProductBySlug('salsa')
    const related = await getRelatedProducts(salsa!)
    expect(related.map((p) => p.slug).sort()).toEqual(['chili-crisp', 'hot-sauce'])
  })
})

describe('search', () => {
  it('matches the name case-insensitively', async () => {
    const { docs } = await searchProducts('CHILI')
    // Not the draft or the hidden-collection hat, though both contain "Chili".
    expect(docs.map((p) => p.slug)).toEqual(['chili-crisp'])
  })

  it('matches the short description', async () => {
    const { docs } = await searchProducts('chipotle')
    expect(docs.map((p) => p.slug)).toEqual(['salsa'])
  })

  it('matches the collection name', async () => {
    const { docs } = await searchProducts('clothing')
    expect(docs.map((p) => p.slug)).toEqual(['scarf'])
  })

  it('combines words across the collection, product name and description in any order', async () => {
    const { docs } = await searchProducts('  chipotle  SAUCES smoky chipotle ')
    expect(docs.map((p) => p.slug)).toEqual(['salsa'])
  })

  it.each(['sauces scarf', 'chili winter', 'chili draft'])(
    'requires every word on a single visible, published product for %s',
    async (query) => {
      expect((await searchProducts(query)).docs).toHaveLength(0)
    },
  )

  it('preserves the chosen price order for search results', async () => {
    const { docs } = await searchProducts('sauces', { sort: 'price-desc' })
    expect(docs.map((p) => p.slug)).toEqual(['chili-crisp', 'hot-sauce', 'salsa'])
  })
})
