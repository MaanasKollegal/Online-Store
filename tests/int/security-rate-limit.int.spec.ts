/**
 * The in-memory rate limiter (src/lib/security/rateLimit.ts) and the table of
 * which request gets which limit (src/lib/security/rateLimitRules.ts).
 * A fake clock makes the time-based behaviour exact.
 */
import { describe, expect, it } from 'vitest'

import { SlidingWindowLimiter, type RateLimitRule } from '@/lib/security/rateLimit'
import { classifyRequest, RATE_LIMIT_RULES, rateLimitMode } from '@/lib/security/rateLimitRules'

const rule: RateLimitRule = { name: 'test', limit: 5, windowMs: 60_000 }

/** A limiter whose clock we move by hand. Starts exactly at a window boundary. */
function setup(options: { maxKeys?: number } = {}) {
  let now = 1_000 * 60_000
  const limiter = new SlidingWindowLimiter({ ...options, now: () => now })
  return {
    limiter,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('SlidingWindowLimiter', () => {
  it('allows up to the limit, then refuses with a Retry-After', () => {
    const { limiter } = setup()
    const results = Array.from({ length: 6 }, () => limiter.check(rule, '203.0.113.7'))
    expect(results.slice(0, 5).every((r) => r.allowed)).toBe(true)
    expect(results.map((r) => r.remaining)).toEqual([4, 3, 2, 1, 0, 0])
    expect(results[5]).toMatchObject({ allowed: false, remaining: 0 })
    expect(results[5].retryAfterSeconds).toBeGreaterThan(0)
  })

  it('counts each client separately', () => {
    const { limiter } = setup()
    for (let i = 0; i < 5; i++) limiter.check(rule, 'a')
    expect(limiter.check(rule, 'a').allowed).toBe(false)
    expect(limiter.check(rule, 'b').allowed).toBe(true)
  })

  it('counts each rule separately for the same client', () => {
    const { limiter } = setup()
    const other: RateLimitRule = { ...rule, name: 'other' }
    for (let i = 0; i < 5; i++) limiter.check(rule, 'a')
    expect(limiter.check(other, 'a').allowed).toBe(true)
  })

  it('does not count refused requests, so backing off works', () => {
    const { limiter, advance } = setup()
    for (let i = 0; i < 5; i++) limiter.check(rule, 'a')
    // Hammering while blocked doesn't extend the block.
    for (let i = 0; i < 50; i++) limiter.check(rule, 'a')
    advance(60_000) // next window: previous = 5, weight 1 → still full
    expect(limiter.check(rule, 'a').allowed).toBe(false)
    advance(30_000) // halfway: 5 × 0.5 = 2.5 → room for 2 more
    expect(limiter.check(rule, 'a').allowed).toBe(true)
    expect(limiter.check(rule, 'a').allowed).toBe(true)
    expect(limiter.check(rule, 'a').allowed).toBe(false)
  })

  it('weights the previous window by how much of it is still in the last minute', () => {
    const { limiter, advance } = setup()
    for (let i = 0; i < 4; i++) limiter.check(rule, 'a')
    advance(60_000 + 45_000) // 45 s into the next window: 4 × 0.25 = 1
    const allowed = Array.from({ length: 5 }, () => limiter.check(rule, 'a').allowed)
    expect(allowed).toEqual([true, true, true, true, false])
  })

  it('forgets a client after two quiet windows', () => {
    const { limiter, advance } = setup()
    for (let i = 0; i < 5; i++) limiter.check(rule, 'a')
    advance(120_000)
    expect(limiter.check(rule, 'a')).toMatchObject({ allowed: true, remaining: 4 })
  })

  it('gives a Retry-After that is actually long enough', () => {
    const { limiter, advance } = setup()
    for (let i = 0; i < 5; i++) limiter.check(rule, 'a')
    advance(10_000)
    const refused = limiter.check(rule, 'a')
    expect(refused.allowed).toBe(false)
    advance(refused.retryAfterSeconds * 1000 - 1_000)
    expect(limiter.check(rule, 'a').allowed).toBe(false)
    advance(1_000)
    expect(limiter.check(rule, 'a').allowed).toBe(true)
  })

  it('never tracks more than maxKeys clients (memory stays bounded)', () => {
    const { limiter } = setup({ maxKeys: 100 })
    for (let i = 0; i < 1_000; i++) limiter.check(rule, `client-${i}`)
    expect(limiter.size).toBeLessThanOrEqual(100)
  })

  it('evicts expired entries before live ones when full', () => {
    const { limiter, advance } = setup({ maxKeys: 10 })
    for (let i = 0; i < 5; i++) limiter.check(rule, 'busy')
    for (let i = 0; i < 9; i++) limiter.check({ ...rule, windowMs: 1_000 }, `old-${i}`)
    advance(5_000) // the 1-second entries are long expired, "busy" is not
    limiter.check(rule, 'newcomer')
    expect(limiter.check(rule, 'busy').allowed).toBe(false) // still remembered
  })
})

describe('classifyRequest', () => {
  const classify = (method: string, pathname: string, headers: Record<string, string> = {}) =>
    classifyRequest({ method, pathname, headers: new Headers(headers) })?.name ?? null

  it.each([
    ['/api/users/login'],
    ['/api/users/forgot-password'],
    ['/api/users/reset-password'],
    ['/api/users/first-register'],
    ['/api/users/unlock'],
    ['/api/users/verify/some-token'],
    ['/api/users/login/'],
  ])('POST %s uses the login budget', (path) => {
    expect(classify('POST', path)).toBe(RATE_LIMIT_RULES.auth.name)
  })

  it('treats GraphQL like the login endpoint (it can log in, and the store does not use it)', () => {
    expect(classify('POST', '/api/graphql')).toBe('auth')
    expect(classify('GET', '/api/graphql-playground')).toBe('api-read')
  })

  it('keeps refresh-token and logout out of the login budget', () => {
    expect(classify('POST', '/api/users/refresh-token')).toBe('api-write')
    expect(classify('POST', '/api/users/logout')).toBe('api-write')
  })

  it('splits the rest of the API into reads and writes', () => {
    expect(classify('GET', '/api/products')).toBe('api-read')
    expect(classify('HEAD', '/api/products')).toBe('api-read')
    expect(classify('OPTIONS', '/api/products')).toBe('api-read')
    expect(classify('PATCH', '/api/products/1')).toBe('api-write')
    expect(classify('DELETE', '/api/users/2')).toBe('api-write')
  })

  it('counts form posts (server actions) on pages', () => {
    expect(classify('POST', '/checkout', { 'next-action': 'abc' })).toBe('form-post')
    expect(classify('POST', '/contact')).toBe('form-post')
  })

  it('separates page views from link prefetches', () => {
    expect(classify('GET', '/products/linen-wrap-dress')).toBe('page')
    expect(classify('GET', '/admin/collections/products')).toBe('page')
    expect(classify('GET', '/shop/clothing', { 'next-router-prefetch': '1' })).toBe('prefetch')
    expect(classify('GET', '/shop/clothing', { 'sec-purpose': 'prefetch;prerender' })).toBe(
      'prefetch',
    )
  })

  it('never limits the Stripe webhook', () => {
    expect(classify('POST', '/api/stripe/webhook')).toBeNull()
  })
})

describe('rateLimitMode', () => {
  it('is on in production and report-only elsewhere by default', () => {
    expect(rateLimitMode({ NODE_ENV: 'production' })).toBe('on')
    expect(rateLimitMode({ NODE_ENV: 'development' })).toBe('report')
    expect(rateLimitMode({})).toBe('report')
  })

  it('follows RATE_LIMIT when set to a known value', () => {
    expect(rateLimitMode({ NODE_ENV: 'production', RATE_LIMIT: 'off' })).toBe('off')
    expect(rateLimitMode({ NODE_ENV: 'development', RATE_LIMIT: ' ON ' })).toBe('on')
    expect(rateLimitMode({ NODE_ENV: 'production', RATE_LIMIT: 'nonsense' })).toBe('on')
  })
})
