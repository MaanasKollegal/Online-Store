/**
 * Creates the starter info pages (src/seed/pages.ts) in the `pages`
 * collection, without ever touching a page that is already there.
 *
 * Used by both seed entry points:
 *
 *   npm run seed         (src/seed/index.ts)     catalog + starter pages
 *   npm run seed:pages   (src/seed/pages-cli.ts) starter pages only
 *
 * Why "create if missing" and never "update":
 * the owner rewrites these pages in the admin (their delivery days, their
 * return window, their privacy policy). That text is precious and exists
 * nowhere else, so the seed must be safe to run any number of times. A page
 * is matched by its slug: if a page with that slug exists in any form, it is
 * skipped, even if it still has the starter text. To get the starter text back
 * for one page, delete that page in the admin and run `npm run seed:pages`.
 */
import type { Payload } from 'payload'

import { pages as starterPages, type SeedPage } from './pages'

export type SeedPagesResult = {
  /** Slugs of the pages this run created. */
  created: string[]
  /** Slugs that already existed and were left exactly as they were. */
  skipped: string[]
}

/**
 * True if any page, published or draft, has (or recently had) this slug.
 *
 * Two queries, because with drafts enabled a page's data lives in two places:
 *
 * 1. The main `pages` table holds one row per page: the published version,
 *    or the draft if the page was never published. This is also the table
 *    with the unique index on `slug`, so creating a duplicate here would fail.
 * 2. The versions table holds every saved draft and publish (up to
 *    `maxPerDoc` per page). Checking it as well catches two cases the main
 *    table misses: an unpublished draft that uses the slug, and a page the
 *    owner renamed (e.g. "faq" → "help"), whose older versions still say
 *    "faq". Without this, the seed would add a second, starter FAQ page next
 *    to the owner's renamed one, and it would appear in the footer.
 *
 * Deleting a page also deletes its versions, so a deleted page counts as
 * missing and the seed will create it again.
 *
 * Both calls use the Local API, which skips access control by default: this
 * is a trusted server-side script and must see drafts too.
 */
async function pageSlugIsTaken(payload: Payload, slug: string): Promise<boolean> {
  const [pages, versions] = await Promise.all([
    payload.count({ collection: 'pages', where: { slug: { equals: slug } } }),
    payload.countVersions({ collection: 'pages', where: { 'version.slug': { equals: slug } } }),
  ])
  return pages.totalDocs + versions.totalDocs > 0
}

/**
 * Create each starter page that doesn't exist yet. Existing pages are never
 * read for content, changed or deleted.
 *
 * New pages are created:
 * - **published** (`_status: 'published'`), so they appear in the store and
 *   footer straight away, instead of hiding as drafts the owner might not
 *   notice;
 * - with **"Contains placeholder text" ticked**, so shoppers see a draft notice
 *   and the [PLACEHOLDERS] are highlighted until the owner rewrites the text
 *   and unticks it;
 * - with **"Last updated" set to today**, which the privacy policy and terms
 *   refer to as their effective date.
 *
 * Pages are created one at a time (not in parallel) because SQLite allows one
 * writer at a time, and so the log lists them in a predictable order.
 *
 * @param seed The pages to create. Defaults to the starter pages; tests can
 *   pass their own list.
 */
export async function seedPages(
  payload: Payload,
  seed: SeedPage[] = starterPages,
): Promise<SeedPagesResult> {
  const result: SeedPagesResult = { created: [], skipped: [] }

  for (const page of seed) {
    if (await pageSlugIsTaken(payload, page.slug)) {
      result.skipped.push(page.slug)
      continue
    }

    await payload.create({
      collection: 'pages',
      data: {
        title: page.title,
        // Passing the slug explicitly matters: the slug field would otherwise
        // be generated from the title ("Delivery & pickup" → "delivery-pickup").
        // Payload keeps a slug given on create and stops auto-generating it.
        slug: page.slug,
        summary: page.summary,
        content: page.content,
        faqs: page.faqs ?? [],
        footerColumn: page.footerColumn,
        sortOrder: page.sortOrder,
        lastUpdated: new Date().toISOString(),
        hasPlaceholderText: true,
        _status: 'published',
      },
    })
    result.created.push(page.slug)
  }

  return result
}

/**
 * Log what `seedPages` did, in words the owner can act on. Shared by both seed
 * entry points so their output reads the same.
 */
export function logSeedPagesResult(payload: Payload, { created, skipped }: SeedPagesResult) {
  if (created.length > 0) {
    payload.logger.info(
      `Created ${created.length} starter page(s): ${created.map((slug) => `/${slug}`).join(', ')}. ` +
        'They contain [PLACEHOLDERS] to fill in: edit them in the admin under Content → Pages.',
    )
  }
  if (skipped.length > 0) {
    payload.logger.info(
      `Kept ${skipped.length} existing page(s) unchanged: ${skipped.map((slug) => `/${slug}`).join(', ')}.`,
    )
  }
  if (created.length === 0 && skipped.length === 0) {
    payload.logger.info('No starter pages to create.')
  }
}
