/**
 * Info pages (Delivery, Returns, FAQ, Privacy, Terms): the slug rules, who
 * may read and edit pages, the storefront queries that must never show a
 * draft, and the FAQ structured data.
 *
 * Runs against the test database (see vitest.config.mts), never the store's.
 */
import config from '@payload-config'
import { getPayload, type Payload, type RequiredDataFromCollectionSlug } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import type { Page, User } from '@/payload-types'
import { buildFaqJsonLd, DEFAULT_FAQ_HEADING, faqAnswerText, faqSectionHeading } from '@/lib/faq'
import { CONTACT_PAGE_SLUG, RESERVED_PAGE_SLUGS, validatePageSlug } from '@/lib/pages'
import { getPageBySlug, getPublishedPages } from '@/lib/queries'

// -----------------------------------------------------------------------------
// Test data helpers
// -----------------------------------------------------------------------------

/**
 * The smallest valid Lexical rich-text value: one paragraph per argument.
 * (src/seed/richText.ts has fuller builders; a local copy keeps this test
 * independent of seed-data changes.)
 */
const lexical = (...paragraphs: string[]) => ({
  root: {
    type: 'root',
    format: '' as const,
    indent: 0,
    version: 1,
    direction: 'ltr' as const,
    children: paragraphs.map((text) => ({
      type: 'paragraph',
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      textFormat: 0,
      children: [
        { type: 'text', text, format: 0, detail: 0, mode: 'normal', style: '', version: 1 },
      ],
    })),
  },
})

let payload: Payload
let admin: User

type PageInput = Omit<Partial<Page>, 'id' | 'createdAt' | 'updatedAt'> & { title: string }

/**
 * Create a page with the Local API as the system (access control skipped),
 * published unless `draft` is true. `slug` may be left out on purpose, to test
 * the generated one, hence the cast (the generated type requires it).
 */
const createPage = (data: PageInput, draft = false) =>
  payload.create({
    collection: 'pages',
    data: {
      footerColumn: 'help',
      _status: draft ? 'draft' : 'published',
      ...data,
    } as RequiredDataFromCollectionSlug<'pages'>,
    draft,
  })

beforeAll(async () => {
  payload = await getPayload({ config })
  // Other test files share this database: start with no pages at all.
  // (Deleting a document also deletes its saved versions and drafts.)
  await payload.delete({ collection: 'pages', where: { id: { exists: true } } })

  // An admin of our own, with the role set explicitly: other test files may
  // already have created users, so "first user becomes admin" can't be relied on.
  const email = 'pages-admin@example.com'
  await payload.delete({ collection: 'users', where: { email: { equals: email } } })
  admin = await payload.create({
    collection: 'users',
    data: { email, password: 'pw-test-1', roles: ['admin'] },
  })
})

// -----------------------------------------------------------------------------
// Slug rules
// -----------------------------------------------------------------------------

describe('validatePageSlug', () => {
  it('accepts lowercase words joined by single hyphens', () => {
    expect(validatePageSlug('delivery')).toBe(true)
    expect(validatePageSlug('delivery-and-pickup')).toBe(true)
    expect(validatePageSlug('size-guide-2027')).toBe(true)
  })

  it('requires a slug', () => {
    for (const empty of ['', null, undefined]) {
      expect(validatePageSlug(empty)).toMatch(/required/i)
    }
  })

  it('rejects uppercase, spaces, double and edge hyphens', () => {
    for (const bad of ['Delivery', 'size guide', 'size--guide', '-faq', 'faq-', 'faq/en', 'café']) {
      expect(validatePageSlug(bad), bad).toMatch(/lowercase letters/i)
    }
  })

  it.each(RESERVED_PAGE_SLUGS.filter((slug) => /^[a-z0-9-]+$/.test(slug)))(
    'rejects the reserved slug "%s"',
    (slug) => {
      expect(validatePageSlug(slug)).toMatch(/already used by the store/)
    },
  )

  it('rejects reserved slugs that are not even slug-shaped ("_next", "robots.txt")', () => {
    // These fail the pattern check first; either way they can never be saved.
    for (const slug of RESERVED_PAGE_SLUGS.filter((s) => !/^[a-z0-9-]+$/.test(s))) {
      expect(validatePageSlug(slug), slug).not.toBe(true)
    }
  })

  it('allows "contact", whose page supplies the /contact intro text', () => {
    expect(CONTACT_PAGE_SLUG).toBe('contact')
    expect(validatePageSlug(CONTACT_PAGE_SLUG)).toBe(true)
  })
})

describe('saving pages with a reserved slug', () => {
  /**
   * The field errors Payload reports when a save is rejected. Checking the
   * message (not just "it threw") proves it was our slug rule that stopped
   * the save, rather than e.g. a missing required field.
   */
  const fieldErrors = async (save: Promise<unknown>) => {
    try {
      await save
    } catch (error) {
      return (error as { data?: { errors?: unknown[] } }).data?.errors
    }
    throw new Error('Expected the save to be rejected')
  }

  it('rejects a page titled "Shop" (its generated slug "shop" is taken)', async () => {
    expect(await fieldErrors(createPage({ title: 'Shop' }))).toEqual([
      expect.objectContaining({
        path: 'slug',
        message: expect.stringContaining('"/shop" is already used by the store'),
      }),
    ])
  })

  it('rejects a manually entered slug "about"', async () => {
    expect(await fieldErrors(createPage({ title: 'About the founders', slug: 'about' }))).toEqual([
      expect.objectContaining({
        path: 'slug',
        message: expect.stringContaining('"/about" is already used by the store'),
      }),
    ])
  })

  it('generates a slug from the title when none is given', async () => {
    const page = await createPage({ title: 'Size Guide' })
    expect(page.slug).toBe('size-guide')
    await payload.delete({ collection: 'pages', id: page.id })
  })
})

// -----------------------------------------------------------------------------
// Access control (what the REST API and admin panel enforce)
// -----------------------------------------------------------------------------

describe('access rules', () => {
  let published: Page
  let draft: Page

  beforeAll(async () => {
    published = await createPage({ title: 'Access published', slug: 'access-published' })
    draft = await createPage({ title: 'Access draft', slug: 'access-draft' }, true)
  })

  /** Slugs of the access-test pages a reader can see. */
  const visibleSlugs = async (user?: User) => {
    const { docs } = await payload.find({
      collection: 'pages',
      where: { slug: { like: 'access-' } },
      overrideAccess: false,
      user,
      depth: 0,
    })
    return docs.map((page) => page.slug).sort()
  }

  it('lets visitors read published pages but not drafts', async () => {
    expect(await visibleSlugs()).toEqual(['access-published'])
    await expect(
      payload.findByID({ collection: 'pages', id: draft.id, overrideAccess: false }),
    ).rejects.toThrow()
  })

  it('stops visitors from creating, editing or deleting pages', async () => {
    await expect(
      payload.create({
        collection: 'pages',
        data: { title: 'Sneaky', slug: 'sneaky', footerColumn: 'help' },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    await expect(
      payload.update({
        collection: 'pages',
        id: published.id,
        data: { title: 'Hacked' },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    await expect(
      payload.delete({ collection: 'pages', id: published.id, overrideAccess: false }),
    ).rejects.toThrow()

    const unchanged = await payload.findByID({ collection: 'pages', id: published.id })
    expect(unchanged.title).toBe('Access published')
  })

  it('lets admins read drafts and create pages', async () => {
    expect(await visibleSlugs(admin)).toEqual(['access-draft', 'access-published'])

    const created = await payload.create({
      collection: 'pages',
      data: { title: 'Access admin', slug: 'access-admin', footerColumn: 'none' },
      overrideAccess: false,
      user: admin,
    })
    expect(created.slug).toBe('access-admin')
    await payload.delete({ collection: 'pages', id: created.id })
  })
})

// -----------------------------------------------------------------------------
// Storefront queries (src/lib/queries.ts)
// -----------------------------------------------------------------------------

describe('getPageBySlug', () => {
  it('returns a published page', async () => {
    await createPage({ title: 'Delivery', slug: 'delivery', content: lexical('Free drop-off.') })
    const page = await getPageBySlug('delivery')
    expect(page?.title).toBe('Delivery')
    expect(page?.content).toEqual(lexical('Free drop-off.'))
  })

  it('treats a draft-only page as missing', async () => {
    await createPage({ title: 'Unfinished', slug: 'unfinished' }, true)
    expect(await getPageBySlug('unfinished')).toBeNull()
  })

  it('returns null for an unknown slug', async () => {
    expect(await getPageBySlug('no-such-page')).toBeNull()
  })

  it('keeps showing the published text while newer changes are only saved as a draft', async () => {
    const page = await createPage({
      title: 'Returns',
      slug: 'returns',
      summary: 'Published summary',
      content: lexical('Published wording.'),
    })

    // "Save draft" in the admin: the edit goes into a new draft version only.
    await payload.update({
      collection: 'pages',
      id: page.id,
      data: { summary: 'Draft summary', content: lexical('Draft wording.'), _status: 'draft' },
      draft: true,
    })

    // Sanity check: the admin really does see the draft...
    const latestDraft = await payload.findByID({ collection: 'pages', id: page.id, draft: true })
    expect(latestDraft.summary).toBe('Draft summary')

    // ...while shoppers still get the published version.
    const shown = await getPageBySlug('returns')
    expect(shown?.summary).toBe('Published summary')
    expect(shown?.content).toEqual(lexical('Published wording.'))
  })
})

describe('getPublishedPages', () => {
  beforeAll(async () => {
    await payload.delete({ collection: 'pages', where: { id: { exists: true } } })
    await createPage({
      title: 'Terms of service',
      slug: 'terms',
      footerColumn: 'legal',
      sortOrder: 2,
    })
    await createPage({
      title: 'Privacy policy',
      slug: 'privacy',
      footerColumn: 'legal',
      sortOrder: 1,
    })
    await createPage({ title: 'Returns', slug: 'returns', sortOrder: 1 })
    // Same sortOrder as Returns: the title breaks the tie.
    await createPage({ title: 'Delivery', slug: 'delivery', sortOrder: 1 })
    await createPage({ title: 'FAQ', slug: 'faq', sortOrder: 0 })
    await createPage({ title: 'Hidden', slug: 'hidden', footerColumn: 'none', sortOrder: 5 })
    await createPage({ title: 'Draft page', slug: 'draft-page', sortOrder: 0 }, true)
  })

  it('lists published pages by sort order, then title, without drafts', async () => {
    const pages = await getPublishedPages()
    expect(pages.map((page) => page.slug)).toEqual([
      'faq',
      'delivery',
      'privacy',
      'returns',
      'terms',
      'hidden',
    ])
  })

  it('returns only what a link needs (no rich text)', async () => {
    const [first] = await getPublishedPages()
    expect(first).toMatchObject({
      id: expect.any(Number),
      title: 'FAQ',
      slug: 'faq',
      footerColumn: 'help',
      updatedAt: expect.any(String),
    })
    expect(first).not.toHaveProperty('content')
    expect(first).not.toHaveProperty('faqs')
    expect(first).not.toHaveProperty('summary')
  })
})

// -----------------------------------------------------------------------------
// FAQ helpers (src/lib/faq.ts)
// -----------------------------------------------------------------------------

describe('FAQ structured data', () => {
  it('builds FAQPage JSON-LD from questions and plain-text answers', () => {
    const jsonLd = buildFaqJsonLd([
      { question: 'Do you deliver outside California?', answer: lexical('Not yet.') },
      {
        question: '  How long do sauces keep?  ',
        answer: lexical('Unopened: 12 months.', 'Opened: refrigerate.'),
      },
    ])
    expect(jsonLd).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Do you deliver outside California?',
          acceptedAnswer: { '@type': 'Answer', text: 'Not yet.' },
        },
        {
          '@type': 'Question',
          name: 'How long do sauces keep?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Unopened: 12 months.\n\nOpened: refrigerate.',
          },
        },
      ],
    })
  })

  it('leaves out rows with a blank question or an empty answer', () => {
    const jsonLd = buildFaqJsonLd([
      { question: '   ', answer: lexical('Orphan answer') },
      { question: 'Empty answer?', answer: lexical('') },
      { question: 'Kept?', answer: lexical('Yes.') },
    ])
    expect(jsonLd?.mainEntity.map((entry) => entry.name)).toEqual(['Kept?'])
  })

  it('returns null when there is nothing to describe', () => {
    expect(buildFaqJsonLd(undefined)).toBeNull()
    expect(buildFaqJsonLd([])).toBeNull()
    expect(buildFaqJsonLd([{ question: 'Empty?', answer: lexical('') }])).toBeNull()
  })

  it('treats a missing or malformed answer as empty text', () => {
    expect(faqAnswerText(null)).toBe('')
    expect(faqAnswerText('not rich text')).toBe('')
    expect(faqAnswerText(lexical('  Spaced    out  '))).toBe('Spaced out')
  })
})

describe('faqSectionHeading', () => {
  it('adds a heading on ordinary pages', () => {
    expect(faqSectionHeading('Delivery')).toBe(DEFAULT_FAQ_HEADING)
    expect(faqSectionHeading('Returns & exchanges')).toBe(DEFAULT_FAQ_HEADING)
  })

  it('skips it when the title already says "questions"', () => {
    for (const title of ['FAQ', 'FAQs', 'Frequently asked questions', 'Q&A', 'Common Question']) {
      expect(faqSectionHeading(title), title).toBeNull()
    }
  })
})
