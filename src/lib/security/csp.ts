/**
 * Content Security Policy (CSP): the browser-enforced list of what a page of
 * this site may load and run.
 *
 * If an attacker ever manages to get HTML into a page (a bug in how some text
 * is displayed, a compromised admin account pasting a <script>, a malicious
 * browser extension injecting markup), the CSP stops the browser from running
 * that script, loading code from other sites, sending data to other sites,
 * or putting the page in someone else's frame.
 *
 * ---------------------------------------------------------------------------
 * How it works here: a fresh "nonce" per page view
 * ---------------------------------------------------------------------------
 * src/proxy.ts calls createNonce() for every page request and sends
 * `script-src 'nonce-<random>' 'strict-dynamic'`. Next.js reads the nonce from
 * the request's CSP header while rendering and stamps it on every <script> it
 * writes (React, the page's bundles, inline hydration data). A script injected
 * by an attacker doesn't know this request's nonce, so it is blocked.
 * 'strict-dynamic' lets those trusted scripts load further chunks
 * (code-splitting) without listing every file.
 *
 * Nonces need pages rendered per request. The storefront already is
 * (`dynamic = 'force-dynamic'` in src/app/(frontend)/layout.tsx), and so is
 * the admin panel. A page made static later would be served with no nonce on
 * its scripts and stop working in the browser, so keep pages dynamic or move
 * to hashes. Official guide: node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md
 *
 * ---------------------------------------------------------------------------
 * Directive by directive (see buildContentSecurityPolicy below)
 * ---------------------------------------------------------------------------
 * default-src 'self'        Anything not listed: only from this site.
 * script-src  nonce + strict-dynamic, plus 'unsafe-eval' in `next dev` only
 *             (React's dev tools rebuild error stacks with eval; production
 *             never uses eval). On /admin also one hash for Payload's
 *             theme script (ADMIN_INLINE_SCRIPT_HASHES below).
 * style-src   'self' 'unsafe-inline'. Inline styles are needed: React
 *             `style={...}` props (next/image, the brand colour variable on
 *             <html>), and the Payload admin uses them throughout. A nonce
 *             can't cover style="" attributes. CSS cannot run JavaScript in
 *             modern browsers, so the risk is limited to defacement.
 * img-src     'self' data: blob:. data: for tiny inline placeholders, blob:
 *             for the admin's preview of a photo before it uploads.
 * font-src    'self' data:. Fonts are self-hosted.
 * connect-src 'self' (+ ws: in dev for hot reload). fetch()/XHR may only talk
 *             to this site, so injected code can't post data elsewhere.
 * media-src, worker-src, manifest-src: this site (+ blob: for workers).
 * object-src 'none'         No Flash/Java/PDF plugins.
 * base-uri 'self'           Injected <base href> can't redirect relative links.
 * form-action 'self' https://checkout.stripe.com
 *             Forms may only submit to this site. Stripe Checkout is listed
 *             because the checkout's server action redirects there; for a
 *             form submitted without JavaScript the browser checks that
 *             redirect against this list.
 * frame-ancestors 'self'    Other sites can't frame the store or admin
 *             (clickjacking). 'self' rather than 'none' keeps Payload's live
 *             preview (an iframe of the storefront inside /admin) possible.
 * upgrade-insecure-requests Only when the site's URL is https: asks the browser
 *             to fetch any stray http:// sub-resource over https.
 * report-uri  Only if CSP_REPORT_URI is set (e.g. a report-uri.com endpoint),
 *             so you hear about blocked scripts on real visitors' browsers.
 *
 * If you add a third-party service that runs in the browser (analytics, a
 * chat widget, Stripe.js, YouTube embeds, or a Payload `json`/`code` field,
 * whose editor loads from cdn.jsdelivr.net), add its domains to the matching
 * directive here, or it will be blocked. The browser console says exactly
 * which directive blocked what.
 */

/**
 * Inline scripts allowed by their SHA-256 hash, for the admin panel only.
 *
 * Payload's admin layout writes one small inline <script> without a nonce:
 * it sets light/dark mode before the first paint when the browser hasn't said
 * which it prefers (Firefox and Safari don't send the Sec-CH-Prefers-Color-
 * Scheme hint; Chrome does, so it never gets this script). Source:
 * node_modules/@payloadcms/next/dist/layouts/Root/ResolveThemeOnClient.js,
 * always rendered with serverTheme "light". A hash allows exactly that text
 * and nothing else.
 *
 * If a Payload upgrade changes the script, tests/int/security-headers.int.spec.ts
 * fails and prints the new hash to put here. Without it the admin still
 * works; Firefox/Safari users in dark mode would see a brief light flash and
 * a CSP warning in the console.
 */
export const ADMIN_INLINE_SCRIPT_HASHES = ['sha256-eW4XVtkvWTCtmjlnNAPE5rZMcNdfXCcVtmT7b4zs/SM=']

/**
 * CSP_MODE in .env:
 *   enforce      block anything the policy doesn't allow (default)
 *   report-only  send Content-Security-Policy-Report-Only: nothing is blocked,
 *                violations only appear in the browser console (and at
 *                CSP_REPORT_URI). The safe way to try out a policy change.
 *   off          no CSP header (emergency switch if something breaks)
 */
export type CspMode = 'enforce' | 'report-only' | 'off'

export function cspMode(
  env: { CSP_MODE?: string } = process.env as { CSP_MODE?: string },
): CspMode {
  const value = env.CSP_MODE?.trim().toLowerCase()
  if (value === 'report-only' || value === 'off') return value
  return 'enforce'
}

/** The response header name for a mode (null for `off`). */
export function cspHeaderName(mode: CspMode): string | null {
  if (mode === 'off') return null
  return mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy'
}

/**
 * A new random nonce: 16 bytes (128 bits) from the platform's cryptographic
 * random generator, base64-encoded. Unique per request and unguessable.
 */
export function createNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export interface CspOptions {
  nonce: string
  /** `next dev`: allows eval (React dev tools) and the hot-reload websocket. */
  isDev: boolean
  /** Adds upgrade-insecure-requests. True when the site's URL is https. */
  upgradeInsecureRequests: boolean
  /** Optional endpoint that receives violation reports. */
  reportUri?: string
  /** Extra inline scripts allowed by hash ('sha256-...'), e.g. ADMIN_INLINE_SCRIPT_HASHES. */
  scriptHashes?: readonly string[]
}

/** The policy as a single header value. */
export function buildContentSecurityPolicy({
  nonce,
  isDev,
  upgradeInsecureRequests,
  reportUri,
  scriptHashes = [],
}: CspOptions): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...scriptHashes
        .filter((hash) => /^sha(256|384|512)-[A-Za-z0-9+/]+=*$/.test(hash))
        .map((hash) => `'${hash}'`),
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...(isDev ? ['ws:', 'wss:'] : [])],
    'media-src': ["'self'", 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'", 'https://checkout.stripe.com'],
    'frame-ancestors': ["'self'"],
  }

  const parts = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`)
  if (upgradeInsecureRequests) parts.push('upgrade-insecure-requests')
  if (reportUri && /^https:\/\/[^\s;,]+$/.test(reportUri)) parts.push(`report-uri ${reportUri}`)
  return parts.join('; ')
}
