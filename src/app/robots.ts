import type { MetadataRoute } from 'next'

import { absoluteUrl, allowIndexing, siteUrl } from '@/lib/seo'

/**
 * /robots.txt: tells search engine crawlers which URLs they may fetch, and
 * where the sitemap is.
 *
 * robots.txt is a request, not a lock: well-behaved crawlers (Google, Bing)
 * obey it, but it hides nothing. Private data is protected by access control,
 * not by this file.
 *
 * Lives at the app root (outside the route groups) because it must be served
 * at exactly /robots.txt.
 *
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/robots.md
 */

/**
 * Generate it per request. Like sitemap.ts, robots.ts is cached at build time
 * by default; reading ALLOW_SEARCH_INDEXING at request time means a staging
 * server can switch indexing off with an .env change and a restart, without
 * rebuilding.
 */
export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  // Test/staging server (ALLOW_SEARCH_INDEXING=false): ask every crawler to
  // stay out entirely. No sitemap line, since there is nothing to advertise.
  // (The pages also carry a "noindex" meta tag, set in the layout.)
  if (!allowIndexing()) {
    return { rules: { userAgent: '*', disallow: '/' } }
  }

  return {
    rules: {
      userAgent: '*',
      allow: [
        '/',
        // Product photos are served by Payload under /api/media/file/. They
        // must stay crawlable: Google Images, the image sitemap and link
        // previews (og:image) all point at these URLs.
        //
        // This works despite "Disallow: /api/" below because crawlers apply
        // the MOST SPECIFIC rule, i.e. the longest matching path, not the
        // first one listed (RFC 9309, section 2.2.2; Google and Bing follow
        // it). For /api/media/file/dress.webp, "Allow: /api/media/file/"
        // (16 characters) beats "Disallow: /api/" (5 characters). For
        // /api/users only the Disallow matches, so it stays blocked.
        '/api/media/file/',
      ],
      disallow: [
        // The admin panel: nothing for shoppers, and only a login screen to a crawler.
        '/admin',
        // Payload's REST and GraphQL API: raw JSON, not pages.
        '/api/',
        // Search results: endless near-duplicate pages (one per query) that
        // Google explicitly asks sites not to let it crawl. Rules match by
        // prefix, so this also covers /search?q=...
        '/search',
      ],
      // Not blocked on purpose: /_next/ (CSS, JavaScript and /_next/image
      // photos). Google renders pages like a browser and needs them.
    },
    sitemap: absoluteUrl('/sitemap.xml'),
    // The preferred domain (e.g. https://example.com rather than
    // www.example.com). Only some crawlers (Yandex) read it; harmless elsewhere.
    host: siteUrl(),
  }
}
