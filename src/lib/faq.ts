/**
 * Helpers for the "Questions & answers" section of info pages (the `faqs`
 * array field on the Pages collection, src/collections/Pages.ts).
 *
 * The section itself is rendered by src/components/PageFaqs.tsx. The logic
 * lives here, in plain functions with no React or database imports, so it can
 * be unit tested (tests/int/pages.int.spec.ts) without rendering anything.
 */
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { convertLexicalToPlaintext } from '@payloadcms/richtext-lexical/plaintext'

import type { Page } from '@/payload-types'

/** One question-and-answer row, exactly as Payload returns it. */
export type PageFaq = NonNullable<Page['faqs']>[number]

/** The heading shown above the questions, unless the page title already says it. */
export const DEFAULT_FAQ_HEADING = 'Questions & answers'

/**
 * The visible heading for a page's questions section, or `null` for none.
 *
 * Why: on a page titled "FAQ" or "Frequently asked questions", an extra
 * "Questions & answers" heading right under the title just repeats it. Any
 * other page (Delivery, Returns, ...) gets the heading so shoppers can see
 * where the policy text ends and the questions begin.
 *
 * @example
 *   faqSectionHeading('Delivery')                    // 'Questions & answers'
 *   faqSectionHeading('Frequently asked questions')  // null
 */
export const faqSectionHeading = (pageTitle: string): string | null =>
  // Whole words only (\b), case-insensitive: "FAQ", "FAQs", "Questions",
  // "Common question", "Q&A" / "Q & A".
  /\b(faqs?|questions?)\b|\bq\s*&\s*a\b/i.test(pageTitle) ? null : DEFAULT_FAQ_HEADING

/**
 * The plain text of a rich-text answer, for structured data.
 *
 * Search engines want text, not the editor's JSON. Payload's converter puts
 * blank lines between paragraphs and line breaks between list items; runs of
 * spaces and tabs are collapsed here so the result reads cleanly.
 */
export const faqAnswerText = (answer: unknown): string => {
  // Rich text is either Lexical's `{ root: {...} }` object or missing; anything
  // else (e.g. a corrupted value) is treated as "no answer" instead of crashing.
  if (!answer || typeof answer !== 'object' || !('root' in answer)) return ''
  return convertLexicalToPlaintext({ data: answer as SerializedEditorState })
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

/** A schema.org FAQPage object, ready for the <JsonLd> component. */
export type FaqPageJsonLd = {
  '@context': 'https://schema.org'
  '@type': 'FAQPage'
  mainEntity: {
    '@type': 'Question'
    name: string
    acceptedAnswer: { '@type': 'Answer'; text: string }
  }[]
}

/**
 * Build FAQPage structured data (https://schema.org/FAQPage) from a page's
 * questions. Returns `null` when there is nothing worth describing, so the
 * caller can skip the `<script>` tag entirely.
 *
 * Rows with a blank question or an answer that has no text are left out:
 * schema.org requires both, and validators flag empty ones as errors.
 *
 * Note: since 2023 Google only shows FAQ rich results for a few well-known
 * government and health sites. The markup is still valid, cheap, and read by
 * other search engines and AI assistants that summarise pages, so it is kept.
 *
 * @example
 *   buildFaqJsonLd([{ question: 'Do you ship?', answer: richTextAnswer }])
 *   // { '@context': 'https://schema.org', '@type': 'FAQPage',
 *   //   mainEntity: [{ '@type': 'Question', name: 'Do you ship?',
 *   //                  acceptedAnswer: { '@type': 'Answer', text: '...' } }] }
 */
export const buildFaqJsonLd = (
  faqs: readonly Pick<PageFaq, 'question' | 'answer'>[] | null | undefined,
): FaqPageJsonLd | null => {
  const mainEntity = (faqs ?? [])
    .map((faq) => ({ name: faq.question?.trim() ?? '', text: faqAnswerText(faq.answer) }))
    .filter(({ name, text }) => name !== '' && text !== '')
    .map(({ name, text }) => ({
      '@type': 'Question' as const,
      name,
      acceptedAnswer: { '@type': 'Answer' as const, text },
    }))

  if (mainEntity.length === 0) return null
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity }
}
