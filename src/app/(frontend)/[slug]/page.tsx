import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageFaqs } from '@/components/PageFaqs'
import { PlaceholderNotice } from '@/components/PlaceholderNotice'
import { RichText } from '@/components/RichText'
import { faqSectionHeading } from '@/lib/faq'
import { CONTACT_PAGE_SLUG, pagePath, validatePageSlug } from '@/lib/pages'
import { getPageBySlug, getSiteSettings } from '@/lib/queries'
import { pageMetadata } from '@/lib/seo'

/**
 * Info pages written in the admin (Admin → Content → Pages): Delivery,
 * Returns, FAQ, Privacy policy, Terms of service, and any page the owner adds
 * later. Each is served at the top level, `/<slug>`, e.g. /delivery.
 *
 * Which URLs end up here: Next.js tries fixed routes first, then this
 * one-segment dynamic route, then the catch-all.
 *
 *   /about, /shop/..., /search, /contact  → their own fixed routes (always win)
 *   /delivery, /faq, /no-such-page        → this file (one segment)
 *   /a/b/c                                → [...unknown]/page.tsx (404)
 *
 * So this route also receives every mistyped one-segment URL, and must answer
 * those with the store's 404 page (`notFound()`), just like the catch-all.
 *
 * Only *published* pages are shown: getPageBySlug filters out drafts, so
 * "Save draft" in the admin never leaks unfinished wording to shoppers.
 */

// Next.js 16 passes route params as a Promise; it must be awaited.
type Props = { params: Promise<{ slug: string }> }

/**
 * Load the published page for a URL slug, or `null` for "404".
 *
 * Cheap guard first: a slug that could never have been saved (reserved for
 * another route such as "about" or "cart", uppercase, dots, `%`-encoded junk
 * from bots probing /wp-login.php, ...) fails `validatePageSlug`, the same
 * rule the admin enforces on save, so it 404s without a database query.
 *
 * `getPageBySlug` is wrapped in React `cache()`, so `generateMetadata` and the
 * page below share one database query per request.
 */
async function findPage(slug: string) {
  if (validatePageSlug(slug) !== true) return null
  return getPageBySlug(slug)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const page = await findPage(slug)
  // The page component below calls notFound(); the 404 page keeps the layout's
  // default title, and Next.js adds `noindex` to it automatically.
  if (!page) return {}

  const settings = await getSiteSettings()
  return pageMetadata(settings, {
    title: page.title,
    // The admin's "summary" doubles as the Google / link-preview description;
    // pageMetadata falls back to the store description when it is empty.
    description: page.summary,
    path: pagePath(page.slug),
    type: 'article',
  })
}

export default async function InfoPage({ params }: Props) {
  const { slug } = await params
  const page = await findPage(slug)
  // Called before anything is rendered, so the response gets a real 404 status
  // (not a 200 with "not found" text), which search engines rely on.
  if (!page) notFound()

  // While "Contains placeholder text" is ticked: show the draft notice and mark
  // every [PLACEHOLDER] in the text and in the answers.
  const isDraftText = Boolean(page.hasPlaceholderText)
  const faqs = page.faqs ?? []
  const hasContent = Boolean(page.content) || faqs.length > 0

  return (
    <div className="container-page max-w-3xl py-10 sm:py-14">
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
        <Link href="/">Home</Link> <span aria-hidden="true">/</span>{' '}
        <span aria-current="page">{page.title}</span>
      </nav>

      <article>
        <header className="mb-8">
          <h1 className="mb-3 text-3xl sm:text-4xl">{page.title}</h1>
          {page.summary && <p className="text-lg text-muted">{page.summary}</p>}
          {page.lastUpdated && (
            <p className="mt-3 text-sm text-muted">
              Last updated <LastUpdated value={page.lastUpdated} />
            </p>
          )}
        </header>

        {isDraftText && <PlaceholderNotice />}

        {hasContent ? (
          <>
            <RichText data={page.content} highlightPlaceholders={isDraftText} />
            <PageFaqs
              faqs={faqs}
              heading={faqSectionHeading(page.title)}
              highlightPlaceholders={isDraftText}
              structuredData={!isDraftText}
            />
          </>
        ) : (
          <p className="text-muted">This page is being written. Please check back soon.</p>
        )}
      </article>

      {/* Every policy raises questions, so point shoppers to a person. (The
          check is a safety net: /contact is its own fixed route, so the
          'contact' page normally never renders here and links to itself.) */}
      {page.slug !== CONTACT_PAGE_SLUG && (
        <p className="mt-12 border-t border-line pt-6 text-muted">
          Still have a question?{' '}
          <Link href={pagePath(CONTACT_PAGE_SLUG)} className="font-semibold text-accent">
            Get in touch
          </Link>
          .
        </p>
      )}
    </div>
  )
}

/**
 * Formats the "Last updated" date, e.g. "December 17, 2026".
 *
 * The admin's date picker is day-only, but Payload stores a full timestamp:
 * noon UTC on the picked day (e.g. 2026-12-17T12:00:00.000Z). Formatting in
 * UTC always prints that day. Formatting in a local time zone would print the
 * day before or after for anyone far enough from UTC, and the server's zone
 * (often UTC on a host, Pacific on the owner's laptop) would make the output
 * depend on where the site runs.
 * `<time dateTime>` gives browsers and search engines the machine-readable day.
 */
function LastUpdated({ value }: { value: string }) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null // never show "Invalid Date"

  const label = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)

  // toISOString() is always UTC too, so the attribute and the label agree.
  return <time dateTime={date.toISOString().slice(0, 10)}>{label}</time>
}
