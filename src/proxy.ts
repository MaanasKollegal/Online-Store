/**
 * Proxy: runs before every page, API and form request is handled.
 * (Next.js 16 renamed "middleware" to "proxy"; same idea, Node.js runtime.
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md)
 *
 * It does two security jobs, in this order:
 *
 *   1. Rate limiting. Counts each request against a per-IP budget for its
 *      kind (login, API read/write, form post, page view, prefetch; numbers
 *      in src/lib/security/rateLimitRules.ts) and answers 429 Too Many
 *      Requests when a client goes over. Stops password guessing, spam and
 *      scripted overload before any database work happens.
 *
 *   2. Content Security Policy for pages. Creates a fresh random nonce, puts
 *      it in the CSP header for the browser and in the request so Next.js
 *      stamps it on its own <script> tags (src/lib/security/csp.ts explains
 *      every directive). API responses are JSON and get no CSP.
 *
 * The fixed security headers (HSTS, nosniff, frame options, ...) are not here:
 * they're in next.config.ts, which also covers files this proxy skips.
 *
 * Switches in .env (all optional; docs/SECURITY-HARDENING.md):
 *   RATE_LIMIT=on|report|off       default: on in production, report in dev
 *   CSP_MODE=enforce|report-only|off   default: enforce
 *   CSP_REPORT_URI=https://...      where browsers send CSP violation reports
 *   TRUSTED_PROXY_COUNT, CLIENT_IP_HEADER   how to find the client's IP
 *                                   (src/lib/security/clientIp.ts)
 *
 * Important: this is a first line of defence, not the only one. Next.js runs
 * server actions on the page's URL, so if a matcher change ever skipped a
 * page, its actions would skip these checks too. Access rules (Payload
 * access control) and validation stay inside each action and collection.
 */
import { NextResponse, type NextRequest } from 'next/server'

import { getClientIp, rateLimitKey } from '@/lib/security/clientIp'
import {
  ADMIN_INLINE_SCRIPT_HASHES,
  buildContentSecurityPolicy,
  createNonce,
  cspHeaderName,
  cspMode,
} from '@/lib/security/csp'
import {
  SlidingWindowLimiter,
  type RateLimitResult,
  type RateLimitRule,
} from '@/lib/security/rateLimit'
import { classifyRequest, rateLimitMode } from '@/lib/security/rateLimitRules'

/**
 * One limiter for the whole server process. Kept on globalThis so `next dev`
 * hot reloads don't start a fresh, empty one on every code change.
 */
const globalStore = globalThis as typeof globalThis & {
  __storeRateLimiter?: SlidingWindowLimiter
  __storeRateLimitLog?: Map<string, number>
}
const limiter = (globalStore.__storeRateLimiter ??= new SlidingWindowLimiter())
const lastLogged = (globalStore.__storeRateLimitLog ??= new Map<string, number>())

export function proxy(request: NextRequest): Response {
  const { pathname } = request.nextUrl

  // ---- 1. Rate limiting -----------------------------------------------------
  const limitMode = rateLimitMode()
  if (limitMode !== 'off') {
    const rule = classifyRequest({ method: request.method, pathname, headers: request.headers })
    if (rule) {
      const key = rateLimitKey(getClientIp(request.headers))
      const result = limiter.check(rule, key)
      if (!result.allowed) {
        logRefusal(rule, key, pathname, limitMode)
        if (limitMode === 'on') return tooManyRequests(request, rule, result)
      }
    }
  }

  // ---- 2. Content Security Policy (pages only) -----------------------------
  if (isApiPath(pathname)) return NextResponse.next()

  const responseHeaderName = cspHeaderName(cspMode())
  if (!responseHeaderName) return NextResponse.next()

  const isDev = process.env.NODE_ENV !== 'production'
  const nonce = createNonce()
  const policy = buildContentSecurityPolicy({
    nonce,
    isDev,
    upgradeInsecureRequests:
      !isDev && (process.env.NEXT_PUBLIC_SERVER_URL ?? '').startsWith('https://'),
    reportUri: process.env.CSP_REPORT_URI,
    // Payload's admin has one inline script without a nonce (see csp.ts).
    scriptHashes: isAdminPath(pathname) ? ADMIN_INLINE_SCRIPT_HASHES : [],
  })

  // Next.js finds the nonce by reading the CSP header on the *request* while
  // it renders the page. Always use the enforcing header name here; the
  // browser never sees request headers. `x-nonce` lets our own server
  // components read it (`(await headers()).get('x-nonce')`) for a future
  // <Script nonce={...}>. Both overwrite anything the client sent.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('Content-Security-Policy', policy)
  requestHeaders.set('x-nonce', nonce)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set(responseHeaderName, policy)
  return response
}

/**
 * Which requests run through the proxy. Skipped (they need neither a CSP nor
 * a rate limit, and skipping them saves work on every image and script):
 *   _next/static, _next/image   built JS/CSS and resized images
 *   api/media                   photo files and uploads. Uploads MUST skip the
 *                               proxy: Next.js buffers request bodies for the
 *                               proxy and cuts them off at 10 MB
 *                               (experimental.proxyClientMaxBodySize), which
 *                               would corrupt a large photo. Uploads need an
 *                               admin login anyway.
 *   files with an extension     favicon.ico, robots.txt, images in /public, ...
 * Must be a constant: Next.js reads it at build time.
 */
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|api/media(?:/|$)|.*\\.(?:ico|png|jpe?g|gif|webp|avif|svg|css|js|map|txt|xml|woff2?|ttf|webmanifest)$).*)',
  ],
}

function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/')
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

/** The 429 response: JSON for the API and server actions, a small page otherwise. */
function tooManyRequests(
  request: NextRequest,
  rule: RateLimitRule,
  result: RateLimitResult,
): Response {
  const headers = new Headers({
    // Standard: how long to wait before retrying.
    'Retry-After': String(result.retryAfterSeconds),
    // IETF draft RateLimit headers (draft-ietf-httpapi-ratelimit-headers):
    // which policy applied (quota q per window w seconds) and when it resets.
    'RateLimit-Policy': `"${rule.name}";q=${rule.limit};w=${Math.round(rule.windowMs / 1000)}`,
    RateLimit: `"${rule.name}";r=0;t=${result.retryAfterSeconds}`,
    'Cache-Control': 'no-store',
  })

  const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60))
  const wait = `${minutes} minute${minutes === 1 ? '' : 's'}`

  const wantsJson =
    isApiPath(request.nextUrl.pathname) ||
    request.headers.has('next-action') ||
    (request.headers.get('accept') ?? '').includes('application/json')

  if (wantsJson) {
    // Same shape as Payload's own errors, so the admin panel shows the message.
    return Response.json(
      { errors: [{ message: `Too many requests. Please wait about ${wait} and try again.` }] },
      { status: 429, headers },
    )
  }

  headers.set('Content-Type', 'text/html; charset=utf-8')
  // This page has no scripts at all; allow only its inline style.
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
  )
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Too many requests</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.6;color:#222}</style>
</head><body><h1>Slow down a little</h1>
<p>We received a lot of requests from your connection in a short time. Please wait about ${wait} and try again.</p>
<p>If you were just shopping normally, sorry about that. Please get in touch and let us know.</p>
</body></html>`
  return new Response(html, { status: 429, headers })
}

/**
 * Logs a refusal at most once a minute per client and rule, so an attack
 * shows up in the server log without flooding it.
 */
function logRefusal(rule: RateLimitRule, key: string, pathname: string, mode: string): void {
  const logKey = `${rule.name}|${key}`
  const now = Date.now()
  if ((lastLogged.get(logKey) ?? 0) > now - 60_000) return
  if (lastLogged.size > 5_000) lastLogged.clear()
  lastLogged.set(logKey, now)
  const action = mode === 'on' ? 'refused (429)' : 'would refuse (RATE_LIMIT=report)'
  console.warn(
    `[rate-limit] ${action}: rule=${rule.name} limit=${rule.limit}/${rule.windowMs / 1000}s client=${key} path=${pathname}`,
  )
}
