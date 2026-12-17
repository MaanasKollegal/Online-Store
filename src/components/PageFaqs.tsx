import { JsonLd } from '@/components/JsonLd'
import { RichText } from '@/components/RichText'
import { cn } from '@/lib/cn'
import { buildFaqJsonLd, DEFAULT_FAQ_HEADING, type PageFaq } from '@/lib/faq'

type Props = {
  /** The page's `faqs` array, as Payload returns it. Renders nothing when empty. */
  faqs: PageFaq[] | null | undefined
  /**
   * Visible heading above the questions. Pass `null` when the page title
   * already says "questions" (see `faqSectionHeading()` in src/lib/faq.ts).
   */
  heading?: string | null
  /** Mark [PLACEHOLDER] text in the answers (the page is flagged as draft text). */
  highlightPlaceholders?: boolean
  /**
   * Add FAQPage structured data for search engines. The info page turns this
   * off while the page is flagged as placeholder text: sample answers such as
   * "within [14 DAYS]" should never end up as answers in search results.
   */
  structuredData?: boolean
}

/**
 * The "Questions & answers" section of an info page: each question is a row
 * that opens to show its answer (an accordion).
 *
 * Built on the browser's native <details>/<summary> elements rather than a
 * React component with state, because:
 *   - it works with JavaScript off or still loading (no 'use client' needed,
 *     so this stays a Server Component and adds no JS to the page);
 *   - keyboard and screen-reader support come for free: <summary> is
 *     focusable, opens with Enter/Space and announces "expanded"/"collapsed";
 *   - the browser's find-in-page (Ctrl/Cmd+F) can search inside closed
 *     answers and opens the matching one (Chrome, Edge, Firefox).
 *
 * Several answers can be open at once (no exclusive `name` attribute), which
 * makes it easier to compare answers.
 */
export function PageFaqs({
  faqs,
  heading = DEFAULT_FAQ_HEADING,
  highlightPlaceholders = false,
  structuredData = true,
}: Props) {
  if (!faqs || faqs.length === 0) return null

  const jsonLd = structuredData ? buildFaqJsonLd(faqs) : null

  return (
    <section
      className="mt-12"
      // A named <section> is a landmark that screen-reader users can jump to.
      // Without a visible heading, it gets its name from aria-label instead.
      {...(heading
        ? { 'aria-labelledby': 'page-faqs-heading' }
        : { 'aria-label': DEFAULT_FAQ_HEADING })}
    >
      {heading && (
        <h2 id="page-faqs-heading" className="mb-4 text-2xl">
          {heading}
        </h2>
      )}

      {/* One card with hairlines between rows, like the About page's contact box. */}
      <div className="divide-y divide-line rounded-[10px] border border-line bg-surface shadow-card">
        {faqs.map((faq, index) => (
          // `group` lets children style themselves on the open state below
          // (`group-open:` = "when the parent <details> has the open attribute").
          <details key={faq.id ?? index} className="group">
            <summary
              className={cn(
                'flex cursor-pointer list-none items-center justify-between gap-4 rounded-[10px] px-5 py-4 font-semibold hover:text-accent',
                // list-none (above) and this rule hide the browser's default ▶
                // triangle (Safari needs the second one); our chevron replaces it.
                '[&::-webkit-details-marker]:hidden',
                // The global :focus-visible ring (styles.css) would sit outside the
                // row and overlap its neighbours; drawing it inset keeps it inside.
                'focus-visible:outline-offset-[-3px]',
              )}
            >
              <span>{faq.question}</span>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                aria-hidden="true"
                // Points down when closed and flips up when open. The global
                // prefers-reduced-motion rule turns the animation off.
                className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
              >
                <path
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m6 9 6 6 6-6"
                />
              </svg>
            </summary>
            <div className="px-5 pb-5">
              <RichText data={faq.answer} highlightPlaceholders={highlightPlaceholders} />
            </div>
          </details>
        ))}
      </div>

      {jsonLd && <JsonLd data={jsonLd} />}
    </section>
  )
}
