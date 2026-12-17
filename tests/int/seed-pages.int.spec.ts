/**
 * The starter info pages (src/seed/pages.ts) and the code that creates them
 * (src/seed/seedPages.ts).
 *
 * Two kinds of check:
 *
 * 1. **The text itself**, without a database: slugs, length limits and
 *    placeholders. Payload would reject an over-long title or a reserved slug
 *    halfway through `npm run seed`, so it's cheaper to catch that here.
 * 2. **Seeding is safe to repeat**: run against the test database, it creates
 *    the pages once, then skips them forever, and never overwrites a page the
 *    owner has edited. This is the promise that lets the owner run
 *    `npm run seed:pages` on a live store.
 */
import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import { CONTACT_PAGE_SLUG, FOOTER_COLUMNS, validatePageSlug } from '@/lib/pages'
import { hasPlaceholders, PLACEHOLDER_PATTERN } from '@/lib/placeholders'
import { pages } from '@/seed/pages'
import { seedPages } from '@/seed/seedPages'

// ---------------------------------------------------------------------------
// Helpers for walking Lexical rich-text JSON
// ---------------------------------------------------------------------------

/** Any node in the rich-text tree; only the keys these helpers read are typed. */
type Node = { type?: string; text?: string; fields?: { url?: string }; children?: Node[] }

/** Every node in a rich-text value, depth first. */
const walk = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(walk)]

const nodesOf = (value: { root: unknown }) => walk(value.root as Node)

/** All visible text of a rich-text value, joined with spaces. */
const textOf = (value: { root: unknown }) =>
  nodesOf(value)
    .map((node) => node.text ?? '')
    .join(' ')

/** Everything a shopper reads on a seed page: title, summary, content, FAQs. */
const allTextOf = (page: (typeof pages)[number]) =>
  [
    page.title,
    page.summary,
    textOf(page.content),
    ...(page.faqs ?? []).flatMap((faq) => [faq.question, textOf(faq.answer)]),
  ].join(' ')

/** All rich-text values of a page (content plus every FAQ answer). */
const richTextsOf = (page: (typeof pages)[number]) => [
  page.content,
  ...(page.faqs ?? []).map((faq) => faq.answer),
]

const seededSlugs = pages.map((page) => page.slug)

// ---------------------------------------------------------------------------
// 1. The starter text
// ---------------------------------------------------------------------------

describe('starter page content', () => {
  it('has the six expected pages with unique slugs', () => {
    expect([...seededSlugs].sort()).toEqual(
      ['contact', 'delivery', 'faq', 'privacy', 'returns', 'terms'].sort(),
    )
    expect(new Set(seededSlugs).size).toBe(seededSlugs.length)
  })

  it('uses slugs the Pages collection accepts', () => {
    for (const slug of seededSlugs) {
      expect(validatePageSlug(slug), slug).toBe(true)
    }
  })

  it('includes the page that supplies the /contact intro', () => {
    expect(seededSlugs).toContain(CONTACT_PAGE_SLUG)
  })

  it('respects the collection’s length limits', () => {
    for (const page of pages) {
      expect(page.title.length, page.slug).toBeGreaterThan(0)
      expect(page.title.length, page.slug).toBeLessThanOrEqual(120)
      // Every page needs a summary: it is also the meta description.
      expect(page.summary.length, page.slug).toBeGreaterThan(0)
      expect(page.summary.length, page.slug).toBeLessThanOrEqual(300)
      for (const faq of page.faqs ?? []) {
        expect(faq.question.length, faq.question).toBeLessThanOrEqual(200)
      }
    }
  })

  it('uses valid footer columns', () => {
    const columns: string[] = FOOTER_COLUMNS.map((column) => column.value)
    for (const page of pages) {
      expect(columns, page.slug).toContain(page.footerColumn)
    }
  })

  it('marks owner-only details as [PLACEHOLDERS] on every policy page', () => {
    // The contact intro may be complete as written; every other page has
    // details only the owner knows (days, prices, business name...).
    for (const page of pages.filter((p) => p.slug !== CONTACT_PAGE_SLUG)) {
      expect(hasPlaceholders(allTextOf(page)), page.slug).toBe(true)
    }
  })

  it('keeps placeholders out of summaries', () => {
    // Summaries become meta descriptions in Google results, where nothing
    // highlights a forgotten placeholder.
    for (const page of pages) {
      expect(hasPlaceholders(page.summary), page.slug).toBe(false)
    }
  })

  it('never turns a placeholder into a link by accident', () => {
    // `[14 DAYS](two weeks)` would be parsed as a link labelled "14 DAYS".
    // Real links in the starter text all point at pages inside the store.
    for (const page of pages) {
      for (const value of richTextsOf(page)) {
        for (const link of nodesOf(value).filter((node) => node.type === 'link')) {
          const label = (link.children ?? []).map((child) => child.text ?? '').join('')
          expect(label, `${page.slug}: link "${label}"`).not.toMatch(
            new RegExp(`^${PLACEHOLDER_PATTERN.source}$`),
          )
          expect(link.fields?.url, `${page.slug}: link "${label}"`).toMatch(/^\/[a-z0-9-]+$/)
        }
      }
    }
  })

  it('gives the FAQ page 10 to 12 questions', () => {
    const faqPage = pages.find((page) => page.slug === 'faq')
    expect(faqPage?.faqs?.length).toBeGreaterThanOrEqual(10)
    expect(faqPage?.faqs?.length).toBeLessThanOrEqual(12)
  })
})

// ---------------------------------------------------------------------------
// 2. Seeding into the database
// ---------------------------------------------------------------------------

describe('seedPages', () => {
  let payload: Payload

  /** All pages in the main table (published, or draft-only), by slug. */
  const findAll = async () => {
    const { docs } = await payload.find({ collection: 'pages', limit: 100, depth: 0 })
    return docs
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    // Start from no pages at all (this is the test database, never the
    // store's), so the spec doesn't depend on what other specs left behind.
    // Deleting a page also deletes its versions.
    await payload.delete({ collection: 'pages', where: { id: { exists: true } } })
  })

  it('creates every starter page, published and flagged as placeholder text', async () => {
    const result = await seedPages(payload)
    expect(result.created).toEqual(seededSlugs)
    expect(result.skipped).toEqual([])

    const docs = await findAll()
    expect(docs.map((doc) => doc.slug).sort()).toEqual([...seededSlugs].sort())
    for (const doc of docs) {
      expect(doc._status, doc.slug).toBe('published')
      expect(doc.hasPlaceholderText, doc.slug).toBe(true)
      expect(doc.lastUpdated, doc.slug).toBeTruthy()
    }

    // The explicit slug wins over the one Payload would generate from the
    // title ("Delivery & pickup" → "delivery-pickup").
    const delivery = docs.find((doc) => doc.slug === 'delivery')
    expect(delivery?.title).toBe('Delivery & pickup')
    expect(delivery?.faqs?.length).toBeGreaterThan(0)
  })

  it('skips everything on a second run and creates no duplicates', async () => {
    const result = await seedPages(payload)
    expect(result.created).toEqual([])
    expect(result.skipped).toEqual(seededSlugs)
    expect(await findAll()).toHaveLength(seededSlugs.length)
  })

  it('never overwrites a page the owner has edited', async () => {
    const [delivery] = (await findAll()).filter((doc) => doc.slug === 'delivery')
    await payload.update({
      collection: 'pages',
      id: delivery.id,
      data: { title: 'Shipping & local pickup', hasPlaceholderText: false, _status: 'published' },
    })

    const result = await seedPages(payload)
    expect(result.skipped).toContain('delivery')

    const after = await payload.findByID({ collection: 'pages', id: delivery.id, depth: 0 })
    expect(after.title).toBe('Shipping & local pickup')
    expect(after.hasPlaceholderText).toBe(false)
    // Editing the title must not have changed the address either.
    expect(after.slug).toBe('delivery')
    expect(await findAll()).toHaveLength(seededSlugs.length)
  })

  it('treats a draft-only page as existing', async () => {
    const [faqPage] = (await findAll()).filter((doc) => doc.slug === 'faq')
    await payload.delete({ collection: 'pages', id: faqPage.id })
    await payload.create({
      collection: 'pages',
      data: { title: 'Questions (my draft)', slug: 'faq', footerColumn: 'help', _status: 'draft' },
    })

    const result = await seedPages(payload)
    expect(result.created).toEqual([])
    expect(result.skipped).toContain('faq')

    const faqs = (await findAll()).filter((doc) => doc.slug === 'faq')
    expect(faqs).toHaveLength(1)
    expect(faqs[0].title).toBe('Questions (my draft)')
  })

  it('does not re-create a page the owner renamed', async () => {
    // Renaming /terms to /terms-of-sale must not bring back a second, starter
    // "Terms of service" page next to it.
    const [termsPage] = (await findAll()).filter((doc) => doc.slug === 'terms')
    await payload.update({
      collection: 'pages',
      id: termsPage.id,
      data: { slug: 'terms-of-sale', _status: 'published' },
    })

    const result = await seedPages(payload)
    expect(result.created).toEqual([])
    expect(result.skipped).toContain('terms')
    expect((await findAll()).map((doc) => doc.slug)).not.toContain('terms')
  })

  it('re-creates a starter page the owner deleted', async () => {
    // Deleting a page (and with it, its version history) is how the owner
    // asks for the starter text back.
    const [privacyPage] = (await findAll()).filter((doc) => doc.slug === 'privacy')
    await payload.delete({ collection: 'pages', id: privacyPage.id })

    const result = await seedPages(payload)
    expect(result.created).toEqual(['privacy'])
    expect((await findAll()).filter((doc) => doc.slug === 'privacy')).toHaveLength(1)
  })
})
