import type { Metadata } from 'next'
import Link from 'next/link'

import { ContactForm } from '@/components/ContactForm'
import { PlaceholderNotice } from '@/components/PlaceholderNotice'
import { RichText } from '@/components/RichText'
import { DEFAULT_CONTACT_TOPIC, isContactTopic, type ContactTopic } from '@/lib/contact'
import { CONTACT_PAGE_SLUG } from '@/lib/pages'
import { getPageBySlug, getSiteSettings } from '@/lib/queries'
import { pageMetadata } from '@/lib/seo'
import { whatsappLink } from '@/lib/whatsapp'

/**
 * Contact page (/contact): intro text, the contact form, and other ways to
 * reach the store.
 *
 * Where each part comes from:
 *   - Title, summary and intro text: the page with slug "contact" in
 *     Admin → Content → Pages (seeded with placeholder text). If that page is
 *     missing or unpublished, the defaults below are used, so /contact always
 *     works and the header's Contact link never 404s.
 *   - The form: src/components/ContactForm.tsx. Messages are saved in
 *     Admin → Customers → Messages (no email is sent yet).
 *   - Email, WhatsApp and Instagram: Admin → Site settings → "About & contact".
 *
 * This is a fixed route, so it wins over the info-page route `[slug]`: the
 * "contact" page document is only ever shown here, around the form.
 */

/** Used when the "contact" page doesn't exist (e.g. before `npm run seed:pages`). */
const DEFAULTS = {
  title: 'Contact us',
  summary: 'Questions about an order, a product or delivery? Send us a message.',
}

type Props = {
  // Next.js 16 passes the query string as a Promise.
  searchParams: Promise<{ topic?: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const [settings, page] = await Promise.all([getSiteSettings(), getPageBySlug(CONTACT_PAGE_SLUG)])
  return pageMetadata(settings, {
    title: page?.title ?? DEFAULTS.title,
    description: page?.summary ?? DEFAULTS.summary,
    path: '/contact',
  })
}

/**
 * The time the form was shown, for the form's spam trap (submissions sent
 * less than 3 seconds later are treated as bots). Read on the server, so it
 * is on the same clock as the check. Kept out of the component body because
 * React components should be pure; this page is rendered per request anyway
 * (the storefront layout sets `dynamic = 'force-dynamic'`).
 */
const formShownAt = () => Date.now()

export default async function ContactPage({ searchParams }: Props) {
  const [settings, page, query] = await Promise.all([
    getSiteSettings(),
    getPageBySlug(CONTACT_PAGE_SLUG),
    searchParams,
  ])

  // /contact?topic=return preselects "A return or exchange" (handy for links
  // from the Returns page). Untrusted input: only known topics are accepted.
  const topic: ContactTopic =
    query.topic && isContactTopic(query.topic) ? query.topic : DEFAULT_CONTACT_TOPIC

  const isDraftText = Boolean(page?.hasPlaceholderText)
  const whatsapp = whatsappLink(settings.whatsappNumber)
  const hasOtherWays = Boolean(settings.contactEmail || whatsapp || settings.instagramUrl)

  return (
    <div className="container-page py-10 sm:py-14">
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
        <Link href="/">Home</Link> <span aria-hidden="true">/</span>{' '}
        <span aria-current="page">{page?.title ?? DEFAULTS.title}</span>
      </nav>

      <header className="mb-8 max-w-3xl">
        <h1 className="mb-3 text-3xl sm:text-4xl">{page?.title ?? DEFAULTS.title}</h1>
        <p className="text-lg text-muted">{page?.summary ?? DEFAULTS.summary}</p>
      </header>

      {isDraftText && (
        <div className="max-w-3xl">
          <PlaceholderNotice />
        </div>
      )}

      {page?.content && (
        <div className="mb-10 max-w-3xl">
          <RichText data={page.content} highlightPlaceholders={isDraftText} />
        </div>
      )}

      {/* Form first on phones; form left, "other ways" right on large screens. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12">
        <section
          aria-labelledby="contact-form-heading"
          className="rounded-[10px] bg-surface p-5 shadow-card sm:p-8"
        >
          <h2 id="contact-form-heading" className="mb-6 text-2xl">
            Send us a message
          </h2>
          <ContactForm startedAt={formShownAt()} defaultTopic={topic} />
        </section>

        <aside aria-label="Other ways to reach us" className="space-y-8">
          {hasOtherWays && (
            <section aria-labelledby="other-ways-heading">
              <h2 id="other-ways-heading" className="mb-3 text-xl">
                Other ways to reach us
              </h2>
              <ul className="space-y-2">
                {settings.contactEmail && (
                  <li>
                    <a href={`mailto:${settings.contactEmail}`} className="break-all">
                      Email: {settings.contactEmail}
                    </a>
                  </li>
                )}
                {whatsapp && (
                  <li>
                    <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                      WhatsApp: +{settings.whatsappNumber}
                    </a>
                  </li>
                )}
                {settings.instagramUrl && (
                  <li>
                    <a href={settings.instagramUrl} target="_blank" rel="noopener noreferrer">
                      Instagram
                    </a>
                  </li>
                )}
              </ul>
            </section>
          )}

          {/* Answers to the most common questions, before anyone has to wait for a reply. */}
          <section aria-labelledby="quick-answers-heading">
            <h2 id="quick-answers-heading" className="mb-3 text-xl">
              Quick answers
            </h2>
            <p className="mb-2 text-muted">
              Before you write, these pages may answer your question:
            </p>
            <ul className="space-y-2">
              <li>
                <Link href="/delivery">Delivery &amp; pickup</Link>
              </li>
              <li>
                <Link href="/returns">Returns &amp; exchanges</Link>
              </li>
              <li>
                <Link href="/faq">Frequently asked questions</Link>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  )
}
