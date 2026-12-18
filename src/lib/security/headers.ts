/**
 * HTTP security headers sent with every response (pages, API, images, JS).
 *
 * next.config.ts applies these through Next.js's `headers()` option. They
 * don't depend on the request, so they live here as plain data; the
 * per-request Content Security Policy is added by src/proxy.ts instead
 * (see ./csp.ts).
 *
 * Check the live site with https://securityheaders.com or
 * https://observatory.mozilla.org once it has a public URL.
 */

export interface HeaderEntry {
  key: string
  value: string
}

/** Headers for every path. */
export const SECURITY_HEADERS: HeaderEntry[] = [
  {
    // HTTPS only, for 2 years, on this domain and its subdomains. Browsers
    // remember it and refuse plain http:// afterwards, which defeats "SSL
    // stripping" on public Wi-Fi. Ignored over plain http (e.g. localhost).
    // Not on the browser preload list: submitting to hstspreload.org is a
    // separate, hard-to-undo decision for after launch (docs/LAUNCH-CHECKLIST.md).
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains',
  },
  {
    // Browsers must trust the Content-Type we send and not "sniff" a file as
    // something else (e.g. run an uploaded file as a script).
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    // Older browsers' version of CSP `frame-ancestors 'self'`: only this
    // site may show our pages in a frame (stops clickjacking on /admin).
    key: 'X-Frame-Options',
    value: 'SAMEORIGIN',
  },
  {
    // When a shopper follows a link to another site, send only our domain,
    // never the full URL. Order pages have a secret token in their URL
    // (/orders/<token>), so this keeps it from leaking to other sites.
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    // Browser features the store never uses are switched off for our pages
    // and anything they embed, so injected code can't ask for them either.
    // (Stripe Checkout runs on Stripe's own site, so `payment` isn't needed.)
    key: 'Permissions-Policy',
    value:
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()',
  },
  {
    // A page we open in a new tab/window (or one that opens ours) can't get a
    // handle on our window. Stripe Checkout is a full-page redirect, so it is
    // unaffected.
    key: 'Cross-Origin-Opener-Policy',
    value: 'same-origin',
  },
  {
    // Legacy Flash/PDF cross-domain policy files: none allowed.
    key: 'X-Permitted-Cross-Domain-Policies',
    value: 'none',
  },
]

/**
 * Extra headers for particular paths, in Next.js `headers()` format.
 * `source` uses path-to-regexp syntax.
 */
export const PATH_SECURITY_HEADERS: { source: string; headers: HeaderEntry[] }[] = [
  {
    // Order pages are private (the URL is the password). Keep them out of
    // search engines, and send no referrer at all to other sites (not even
    // our domain). `same-origin`, not `no-referrer`: with no-referrer,
    // browsers send `Origin: null` on same-site form posts, and Next.js
    // rejects server actions (the order page's "Pay now") without a
    // matching Origin as a CSRF attempt.
    source: '/orders/:path*',
    headers: [
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ],
  },
  {
    // The admin panel and the API have no business in search results.
    source: '/admin/:path*',
    headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
  },
  {
    source: '/api/:path*',
    headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
  },
]
