/**
 * The Content Security Policy builder (src/lib/security/csp.ts), the fixed
 * headers (src/lib/security/headers.ts) and the proxy that applies the CSP
 * and rate limits (src/proxy.ts), called directly with fake requests.
 *
 * The e2e test tests/e2e/security.e2e.spec.ts checks the same things against
 * the real server and browser.
 */
import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  ADMIN_INLINE_SCRIPT_HASHES,
  buildContentSecurityPolicy,
  createNonce,
  cspHeaderName,
  cspMode,
} from '@/lib/security/csp'
import { PATH_SECURITY_HEADERS, SECURITY_HEADERS } from '@/lib/security/headers'
import type { SlidingWindowLimiter } from '@/lib/security/rateLimit'
import { config, proxy } from '@/proxy'

// Deep import (not in the package's public exports) on purpose: this test
// exists to notice when Payload changes this exact script.
import { ResolveThemeOnClient } from '../../node_modules/@payloadcms/next/dist/layouts/Root/ResolveThemeOnClient.js'

/** Parses "a x y; b z" into { a: ['x','y'], b: ['z'] }. */
function parseCsp(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/)
      return [name, values]
    }),
  )
}

describe('buildContentSecurityPolicy', () => {
  const base = { nonce: 'abc123', isDev: false, upgradeInsecureRequests: false }

  it('allows scripts only with the nonce (plus what they load)', () => {
    const csp = parseCsp(buildContentSecurityPolicy(base))
    expect(csp['script-src']).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"])
    expect(csp['script-src']).not.toContain("'unsafe-inline'")
    expect(csp['script-src']).not.toContain("'unsafe-eval'")
  })

  it('blocks plugins, base-tag tricks and framing by other sites', () => {
    const csp = parseCsp(buildContentSecurityPolicy(base))
    expect(csp['object-src']).toEqual(["'none'"])
    expect(csp['base-uri']).toEqual(["'self'"])
    expect(csp['frame-ancestors']).toEqual(["'self'"])
    expect(csp['default-src']).toEqual(["'self'"])
    expect(csp['connect-src']).toEqual(["'self'"])
  })

  it('lets forms go only to this site and Stripe Checkout', () => {
    const csp = parseCsp(buildContentSecurityPolicy(base))
    expect(csp['form-action']).toEqual(["'self'", 'https://checkout.stripe.com'])
  })

  it('adds eval and the hot-reload websocket in development only', () => {
    const csp = parseCsp(buildContentSecurityPolicy({ ...base, isDev: true }))
    expect(csp['script-src']).toContain("'unsafe-eval'")
    expect(csp['connect-src']).toEqual(["'self'", 'ws:', 'wss:'])
  })

  it('adds upgrade-insecure-requests and report-uri only when asked', () => {
    expect(buildContentSecurityPolicy(base)).not.toContain('upgrade-insecure-requests')
    const policy = buildContentSecurityPolicy({
      ...base,
      upgradeInsecureRequests: true,
      reportUri: 'https://example.report-uri.com/r/d/csp/enforce',
    })
    expect(policy).toContain('upgrade-insecure-requests')
    expect(policy).toContain('report-uri https://example.report-uri.com/r/d/csp/enforce')
  })

  it('ignores a report URI that is not plain https (no header injection)', () => {
    const policy = buildContentSecurityPolicy({
      ...base,
      reportUri: 'https://x.test; script-src *',
    })
    expect(policy).not.toContain('report-uri')
  })
})

describe("Payload admin's inline theme script", () => {
  it('is allowed by the hash in ADMIN_INLINE_SCRIPT_HASHES', () => {
    // Payload renders it with serverTheme "light" whenever it renders it
    // (node_modules/@payloadcms/next/dist/utilities/getRequestTheme.js).
    const html = renderToStaticMarkup(createElement(ResolveThemeOnClient, { serverTheme: 'light' }))
    const script = /^<script>([\s\S]*)<\/script>$/.exec(html)?.[1] ?? ''
    const hash = `sha256-${createHash('sha256').update(script).digest('base64')}`
    // If this fails after a Payload upgrade, replace the hash in
    // src/lib/security/csp.ts with the one printed here.
    expect(ADMIN_INLINE_SCRIPT_HASHES, `new hash: ${hash}`).toContain(hash)
  })

  it('only accepts well-formed hashes (no way to smuggle in directives)', () => {
    const policy = buildContentSecurityPolicy({
      nonce: 'n',
      isDev: false,
      upgradeInsecureRequests: false,
      scriptHashes: [...ADMIN_INLINE_SCRIPT_HASHES, "sha256-x'; script-src *"],
    })
    expect(policy).toContain(`'${ADMIN_INLINE_SCRIPT_HASHES[0]}'`)
    expect(policy).not.toContain('script-src *')
  })
})

describe('nonces and modes', () => {
  it('makes a new 128-bit nonce every time', () => {
    const nonces = new Set(Array.from({ length: 100 }, () => createNonce()))
    expect(nonces.size).toBe(100)
    for (const nonce of nonces) expect(atob(nonce)).toHaveLength(16)
  })

  it('reads CSP_MODE, defaulting to enforce', () => {
    expect(cspMode({})).toBe('enforce')
    expect(cspMode({ CSP_MODE: 'report-only' })).toBe('report-only')
    expect(cspMode({ CSP_MODE: 'OFF' })).toBe('off')
    expect(cspMode({ CSP_MODE: 'typo' })).toBe('enforce')
    expect(cspHeaderName('enforce')).toBe('Content-Security-Policy')
    expect(cspHeaderName('report-only')).toBe('Content-Security-Policy-Report-Only')
    expect(cspHeaderName('off')).toBeNull()
  })
})

describe('fixed security headers', () => {
  const header = (key: string) => SECURITY_HEADERS.find((h) => h.key === key)?.value

  it('covers the standard set', () => {
    expect(header('Strict-Transport-Security')).toMatch(/max-age=\d{8}/)
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('X-Frame-Options')).toBe('SAMEORIGIN')
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(header('Permissions-Policy')).toContain('camera=()')
    expect(header('Cross-Origin-Opener-Policy')).toBe('same-origin')
  })

  it('keeps order pages out of search engines without breaking their forms', () => {
    const orders = PATH_SECURITY_HEADERS.find((rule) => rule.source === '/orders/:path*')
    expect(orders?.headers).toContainEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' })
    // `no-referrer` would make browsers send Origin: null on the page's own
    // form posts, which Next.js rejects as CSRF.
    expect(orders?.headers).toContainEqual({ key: 'Referrer-Policy', value: 'same-origin' })
  })
})

describe('proxy matcher', () => {
  // Next.js compiles the matcher with path-to-regexp; for this pattern (one
  // anonymous group) that is the same as a plain anchored regular expression.
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path)

  it.each([
    '/',
    '/products/linen-wrap-dress',
    '/checkout',
    '/admin',
    '/admin/collections/media',
    '/api/users/login',
    '/api/products',
    '/api/mediakit',
  ])('runs on %s', (path) => {
    expect(matches(path)).toBe(true)
  })

  it.each([
    '/_next/static/chunks/main.js',
    '/_next/image',
    '/api/media',
    '/api/media/file/dress.jpg',
    '/api/media/12',
    '/favicon.ico',
    '/robots.txt',
    '/images/hero.webp',
  ])('skips %s', (path) => {
    expect(matches(path)).toBe(false)
  })
})

describe('proxy', () => {
  const saved = { ...process.env }
  const limiter = () =>
    (globalThis as { __storeRateLimiter?: SlidingWindowLimiter }).__storeRateLimiter

  beforeEach(() => {
    limiter()?.reset()
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  const request = (path: string, init: { method?: string; ip?: string } = {}) =>
    new NextRequest(`http://localhost:3000${path}`, {
      method: init.method ?? 'GET',
      headers: { 'x-forwarded-for': init.ip ?? '203.0.113.7' },
    })

  it('sends a CSP with a fresh nonce on pages and passes it to Next.js', () => {
    const first = proxy(request('/'))
    const second = proxy(request('/'))
    const policy = first.headers.get('content-security-policy') ?? ''
    expect(policy).toMatch(/'nonce-[A-Za-z0-9+/=]{24}'/)
    expect(policy).not.toBe(second.headers.get('content-security-policy'))
    // NextResponse.next({ request: { headers } }) forwards request headers as
    // x-middleware-request-*; Next.js reads the nonce from there.
    expect(first.headers.get('x-middleware-request-content-security-policy')).toBe(policy)
    expect(first.headers.get('x-middleware-request-x-nonce')).toBe(
      /'nonce-([^']+)'/.exec(policy)?.[1],
    )
  })

  it("adds the admin theme script's hash on admin pages only", () => {
    const hash = `'${ADMIN_INLINE_SCRIPT_HASHES[0]}'`
    expect(proxy(request('/admin/login')).headers.get('content-security-policy')).toContain(hash)
    expect(proxy(request('/')).headers.get('content-security-policy')).not.toContain(hash)
  })

  it('sends no CSP on API responses', () => {
    expect(proxy(request('/api/products')).headers.get('content-security-policy')).toBeNull()
  })

  it('switches to report-only or off with CSP_MODE', () => {
    process.env.CSP_MODE = 'report-only'
    const reportOnly = proxy(request('/'))
    expect(reportOnly.headers.get('content-security-policy')).toBeNull()
    expect(reportOnly.headers.get('content-security-policy-report-only')).toContain('nonce-')
    process.env.CSP_MODE = 'off'
    const off = proxy(request('/'))
    expect(off.headers.get('content-security-policy')).toBeNull()
    expect(off.headers.get('content-security-policy-report-only')).toBeNull()
  })

  it('answers 429 after 10 login attempts from one IP, as JSON with Retry-After', async () => {
    process.env.RATE_LIMIT = 'on'
    const statuses = Array.from(
      { length: 11 },
      () => proxy(request('/api/users/login', { method: 'POST' })).status,
    )
    expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true)
    const refused = proxy(request('/api/users/login', { method: 'POST' }))
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(refused.headers.get('ratelimit-policy')).toBe('"auth";q=10;w=900')
    // Payload's error shape, so the admin login form shows the message.
    expect(await refused.json()).toEqual({
      errors: [
        {
          message: expect.stringMatching(
            /^Too many requests\. Please wait about \d+ minutes? and try again\.$/,
          ),
        },
      ],
    })
    // Another client is unaffected.
    expect(proxy(request('/api/users/login', { method: 'POST', ip: '198.51.100.9' })).status).toBe(
      200,
    )
  })

  it('cannot be dodged by sending a fake X-Forwarded-For first entry', () => {
    process.env.RATE_LIMIT = 'on'
    const attempt = (i: number) =>
      proxy(request('/api/users/login', { method: 'POST', ip: `10.0.0.${i}, 203.0.113.7` }))
    const statuses = Array.from({ length: 11 }, (_, i) => attempt(i).status)
    expect(statuses.at(-1)).toBe(429)
  })

  it('answers page floods with a small HTML page', async () => {
    process.env.RATE_LIMIT = 'on'
    for (let i = 0; i < 300; i++) proxy(request('/'))
    const refused = proxy(request('/'))
    expect(refused.status).toBe(429)
    expect(refused.headers.get('content-type')).toContain('text/html')
    expect(await refused.text()).toContain('Slow down a little')
  })

  it('only logs, never blocks, with RATE_LIMIT=report', () => {
    process.env.RATE_LIMIT = 'report'
    const statuses = Array.from(
      { length: 20 },
      () => proxy(request('/api/users/login', { method: 'POST' })).status,
    )
    expect(statuses.every((status) => status === 200)).toBe(true)
  })

  it('does not count anything with RATE_LIMIT=off', () => {
    process.env.RATE_LIMIT = 'off'
    for (let i = 0; i < 20; i++) proxy(request('/api/users/login', { method: 'POST' }))
    expect(limiter()?.size ?? 0).toBe(0)
  })
})
