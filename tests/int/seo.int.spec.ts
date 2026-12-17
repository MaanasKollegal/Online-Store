/**
 * SEO: metadata helpers (src/lib/seo.ts), structured data builders
 * (src/lib/structuredData.ts), robots.txt (src/app/robots.ts) and the
 * sitemap (src/app/sitemap.ts, against the test database).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import type { Media, Product, SiteSetting } from '@/payload-types'
import { getPayloadClient } from '@/lib/queries'
import {
  absoluteUrl,
  collectionsLine,
  defaultShareImage,
  pageMetadata,
  readableTextColor,
  safeHexColor,
  serializeJsonLd,
  shareCardText,
  siteUrl,
} from '@/lib/seo'
import {
  breadcrumbJsonLd,
  organizationJsonLd,
  priceToDecimalString,
  productJsonLd,
  schemaAvailability,
} from '@/lib/structuredData'

// Tests run with NEXT_PUBLIC_SERVER_URL from .env, or the localhost default.
const BASE = siteUrl()

/** Just enough of a SiteSetting for the helpers. */
const settings = (overrides: Partial<SiteSetting> = {}): SiteSetting =>
  ({
    id: 1,
    storeName: 'Test Store',
    tagline: 'Clothes, sauces and jewelry',
    accentColor: '#8A4B3C',
    heroHeading: 'Hello',
    ...overrides,
  }) as SiteSetting

/** A populated Media document. */
const media = (url: string, extra: Partial<Media> = {}): Media =>
  ({
    id: 1,
    alt: 'A photo',
    url,
    width: 2400,
    height: 1600,
    updatedAt: '',
    createdAt: '',
    ...extra,
  }) as Media

describe('URLs', () => {
  it('builds absolute URLs on the store domain without double slashes', () => {
    expect(absoluteUrl('/products/x')).toBe(`${BASE}/products/x`)
    expect(absoluteUrl('/')).toBe(`${BASE}/`)
    // Already absolute URLs pass through unchanged.
    expect(absoluteUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png')
  })
})

describe('pageMetadata', () => {
  it('returns complete Open Graph and Twitter objects with a canonical URL', () => {
    const meta = pageMetadata(settings(), {
      title: 'Delivery',
      description: 'How we deliver',
      path: '/delivery',
      type: 'article',
    })
    expect(meta.title).toBe('Delivery')
    expect(meta.description).toBe('How we deliver')
    // Absolute, so the canonical URL is right even when the page is reached
    // through another host name (e.g. www. or a preview URL).
    expect(meta.alternates?.canonical).toBe(`${BASE}/delivery`)
    expect(meta.openGraph).toMatchObject({
      type: 'article',
      siteName: 'Test Store',
      locale: 'en_US',
      url: `${BASE}/delivery`,
      title: 'Delivery',
    })
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image', title: 'Delivery' })
    expect(meta.robots).toBeUndefined()
  })

  it('falls back to the store description, then the tagline', () => {
    expect(pageMetadata(settings({ seoDescription: 'SEO text' }), { path: '/' }).description).toBe(
      'SEO text',
    )
    expect(pageMetadata(settings(), { path: '/' }).description).toBe('Clothes, sauces and jewelry')
  })

  it('leaves the title out on the home page, so the layout default applies', () => {
    const meta = pageMetadata(settings(), { path: '/' })
    expect(meta.title).toBeUndefined()
    expect(meta.openGraph).toMatchObject({ title: 'Test Store' })
  })

  it('marks pages as noindex when asked', () => {
    expect(pageMetadata(settings(), { path: '/search', noIndex: true }).robots).toMatchObject({
      index: false,
    })
  })
})

describe('default share image', () => {
  it('prefers the link preview image, then the hero photo, then the generated card', () => {
    const share = media('/api/media/file/share.jpg')
    const hero = media('/api/media/file/hero.jpg')

    expect(defaultShareImage(settings({ shareImage: share, heroImage: hero })).url).toBe(
      `${BASE}/api/media/file/share.jpg`,
    )
    expect(defaultShareImage(settings({ heroImage: hero })).url).toBe(
      `${BASE}/api/media/file/hero.jpg`,
    )
    expect(defaultShareImage(settings())).toMatchObject({
      url: `${BASE}/og-image`,
      width: 1200,
      height: 630,
    })
  })

  it('uses the 1280px "large" copy of an upload when there is one', () => {
    const photo = media('/api/media/file/big.jpg', {
      sizes: { large: { url: '/api/media/file/big-1280.webp', width: 1280, height: 853 } },
    } as Partial<Media>)
    expect(defaultShareImage(settings({ shareImage: photo }))).toMatchObject({
      url: `${BASE}/api/media/file/big-1280.webp`,
      width: 1280,
      height: 853,
    })
  })
})

describe('share card helpers', () => {
  it('only accepts #RRGGBB colours', () => {
    expect(safeHexColor('#123abc')).toBe('#123abc')
    expect(safeHexColor('red')).toBe('#8A4B3C')
    expect(safeHexColor('#123')).toBe('#8A4B3C')
    expect(safeHexColor(null, '#000000')).toBe('#000000')
  })

  it('picks readable text for light and dark backgrounds', () => {
    expect(readableTextColor('#8A4B3C')).toBe('#FFFFFF') // brand burgundy
    expect(readableTextColor('#F6E7C8')).not.toBe('#FFFFFF') // pale cream
  })

  it('strips emoji, collapses spaces and truncates with an ellipsis', () => {
    expect(shareCardText('  Spicy  🌶️ Store ', 50)).toBe('Spicy Store')
    expect(shareCardText('abcdefghij', 5)).toBe('abcd…')
    expect(shareCardText(null, 5)).toBe('')
  })

  it('lists collections, with "& more" past the maximum', () => {
    expect(collectionsLine(['Clothing', 'Sauces'])).toBe('Clothing · Sauces')
    expect(collectionsLine(['A', 'B', 'C'], 2)).toBe('A · B & more')
  })
})

describe('JSON-LD', () => {
  it('escapes "<" so a product name cannot close the script tag', () => {
    const json = serializeJsonLd({ name: 'Bad </script><script>alert(1)</script>' })
    expect(json).not.toContain('<')
    expect(JSON.parse(json).name).toBe('Bad </script><script>alert(1)</script>')
  })

  it('formats cents as a decimal price string', () => {
    expect(priceToDecimalString(2400)).toBe('24.00')
    expect(priceToDecimalString(1999)).toBe('19.99')
    expect(priceToDecimalString(5)).toBe('0.05')
  })

  it('maps stock to schema.org availability (low stock is still in stock)', () => {
    expect(schemaAvailability({ inventory: 10 })).toBe('https://schema.org/InStock')
    expect(schemaAvailability({ inventory: 1 })).toBe('https://schema.org/InStock')
    expect(schemaAvailability({ inventory: 0 })).toBe('https://schema.org/OutOfStock')
  })

  it('describes a product with an offer in USD', () => {
    const product = {
      id: 1,
      title: 'Chili Crisp',
      slug: 'chili-crisp',
      shortDescription: 'Crunchy',
      priceInUSD: 1400,
      inventory: 0,
      category: { id: 2, title: 'Sauces', slug: 'sauces' },
      gallery: [{ image: media('/api/media/file/crisp.png') }],
    } as unknown as Product

    expect(productJsonLd(product, { storeName: 'Test Store' })).toMatchObject({
      '@type': 'Product',
      name: 'Chili Crisp',
      url: `${BASE}/products/chili-crisp`,
      image: [`${BASE}/api/media/file/crisp.png`],
      category: 'Sauces',
      brand: { name: 'Test Store' },
      offers: {
        price: '14.00',
        priceCurrency: 'USD',
        availability: 'https://schema.org/OutOfStock',
      },
    })
  })

  it('leaves the offer out when a product has no price', () => {
    const product = { id: 1, title: 'X', slug: 'x', category: 1 } as unknown as Product
    expect(productJsonLd(product, { storeName: 'S' }).offers).toBeUndefined()
  })

  it('numbers breadcrumb steps from 1 with absolute URLs', () => {
    const crumbs = breadcrumbJsonLd([
      { name: 'Home', path: '/' },
      { name: 'Sauces', path: '/shop/sauces' },
    ])
    expect(crumbs.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${BASE}/` },
      { '@type': 'ListItem', position: 2, name: 'Sauces', item: `${BASE}/shop/sauces` },
    ])
  })

  it('describes the store as an OnlineStore serving California', () => {
    const org = organizationJsonLd(
      settings({ contactEmail: 'hi@example.com', instagramUrl: 'https://instagram.com/x' }),
    )
    expect(org).toMatchObject({
      '@type': 'OnlineStore',
      name: 'Test Store',
      email: 'hi@example.com',
      sameAs: ['https://instagram.com/x'],
      areaServed: { name: 'California' },
    })
  })
})

describe('robots.txt', () => {
  const original = process.env.ALLOW_SEARCH_INDEXING
  afterEach(() => {
    if (original === undefined) delete process.env.ALLOW_SEARCH_INDEXING
    else process.env.ALLOW_SEARCH_INDEXING = original
  })

  it('allows the store, blocks admin, API and search, keeps photos crawlable', () => {
    delete process.env.ALLOW_SEARCH_INDEXING
    const result = robots()
    expect(result.sitemap).toBe(`${BASE}/sitemap.xml`)
    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules
    expect(rules.allow).toEqual(expect.arrayContaining(['/', '/api/media/file/']))
    expect(rules.disallow).toEqual(expect.arrayContaining(['/admin', '/api/', '/search']))
  })

  it('blocks everything when ALLOW_SEARCH_INDEXING=false', () => {
    process.env.ALLOW_SEARCH_INDEXING = 'false'
    const result = robots()
    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules
    expect(rules.disallow).toBe('/')
    expect(result.sitemap).toBeUndefined()
  })
})

describe('sitemap.xml', () => {
  beforeAll(async () => {
    const payload = await getPayloadClient()
    // Start from an empty catalog and no pages (this is the test database).
    await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
    await payload.delete({ collection: 'categories', where: { id: { exists: true } } })
    await payload.delete({ collection: 'pages', where: { id: { exists: true } } })

    const shown = await payload.create({
      collection: 'categories',
      data: { title: 'Sauces', slug: 'sauces' },
    })
    const hidden = await payload.create({
      collection: 'categories',
      data: { title: 'Winter', slug: 'winter', visible: false },
    })
    const product = (slug: string, category: number, status: 'published' | 'draft') =>
      payload.create({
        collection: 'products',
        data: {
          title: slug,
          slug,
          category,
          _status: status,
          priceInUSDEnabled: true,
          priceInUSD: 1000,
          inventory: 3,
        },
      })
    await product('salsa', shown.id, 'published')
    await product('secret-sauce', shown.id, 'draft')
    await product('wool-hat', hidden.id, 'published')

    const page = (slug: string, status: 'published' | 'draft') =>
      payload.create({
        collection: 'pages',
        data: { title: slug, slug, _status: status, footerColumn: 'help' },
      })
    await page('delivery', 'published')
    await page('upcoming-sale', 'draft')
    await page('contact', 'published')
  })

  it('lists exactly the public pages, each once', async () => {
    const urls = (await sitemap()).map((entry) => entry.url)

    expect(urls).toEqual(
      expect.arrayContaining([
        `${BASE}/`,
        `${BASE}/about`,
        `${BASE}/contact`,
        `${BASE}/delivery`,
        `${BASE}/shop/sauces`,
        `${BASE}/products/salsa`,
      ]),
    )
    // Drafts, hidden collections and their products stay out.
    expect(urls).not.toContain(`${BASE}/products/secret-sauce`)
    expect(urls).not.toContain(`${BASE}/products/wool-hat`)
    expect(urls).not.toContain(`${BASE}/shop/winter`)
    expect(urls).not.toContain(`${BASE}/upcoming-sale`)
    // The "contact" page doc is the intro of /contact, listed once.
    expect(urls.filter((url) => url === `${BASE}/contact`)).toHaveLength(1)
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('dates products and pages, and never writes an invalid date', async () => {
    const entries = await sitemap()
    // Entries backed by a document always have a date...
    for (const path of ['/products/salsa', '/delivery', '/shop/sauces']) {
      const entry = entries.find((e) => e.url === `${BASE}${path}`)
      expect(entry?.lastModified).toBeInstanceOf(Date)
    }
    // ...and an unknown date (e.g. Site settings never saved, for /about) is
    // left out rather than written as "Invalid Date".
    for (const entry of entries) {
      if (entry.lastModified === undefined) continue
      expect(Number.isNaN(new Date(entry.lastModified).getTime())).toBe(false)
    }
  })
})
