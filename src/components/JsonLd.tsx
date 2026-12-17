import { serializeJsonLd } from '@/lib/seo'

/**
 * Structured data for search engines (https://schema.org), rendered as a
 * `<script type="application/ld+json">` tag. Invisible to shoppers; Google
 * uses it for rich results such as price and stock under a product link.
 *
 * Check a page's output with https://search.google.com/test/rich-results or
 * https://validator.schema.org once the site is online.
 */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      // Safe: serializeJsonLd escapes "<", so the content can't close the tag.
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  )
}
