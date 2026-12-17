/**
 * The Contact form's server side: validation (src/lib/contact.ts), the rate
 * limiter (src/lib/rateLimit.ts) and submitContactMessage
 * (src/lib/contactMessages.ts), which saves messages for the admin.
 *
 * Each test that saves messages passes its own rate limiter and clock, so
 * tests never depend on each other or on real time.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { CONTACT_LIMITS, CONTACT_SPAM_TRAPS, parseContactForm } from '@/lib/contact'
import {
  CONTACT_RATE_LIMIT,
  checkSpamTraps,
  clientIpFromHeaders,
  createContactRateLimiter,
  submitContactMessage,
} from '@/lib/contactMessages'
import { getPayloadClient } from '@/lib/queries'
import { SlidingWindowRateLimiter } from '@/lib/rateLimit'

/** A fixed "now" for the tests: 17 Dec 2026, 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 17, 12)

/** A valid submission whose spam-trap clock started 10 seconds ago. */
const validForm = (overrides: Record<string, string> = {}) => ({
  name: 'Jane Shopper',
  email: 'jane@example.com',
  phone: '',
  topic: 'order',
  orderNumber: 'A-1001',
  message: 'Hi! When will my order arrive?',
  [CONTACT_SPAM_TRAPS.honeypotField]: '',
  [CONTACT_SPAM_TRAPS.startedAtField]: String(NOW - 10_000),
  ...overrides,
})

/** The same data as a real FormData, as the browser sends it. */
const asFormData = (values: Record<string, string>) => {
  const formData = new FormData()
  for (const [key, value] of Object.entries(values)) formData.set(key, value)
  return formData
}

const countMessages = async () => {
  const payload = await getPayloadClient()
  return (await payload.count({ collection: 'contact-messages' })).totalDocs
}

beforeAll(async () => {
  const payload = await getPayloadClient()
  await payload.delete({ collection: 'contact-messages', where: { id: { exists: true } } })
})

describe('parseContactForm', () => {
  it('accepts a valid message, trimming text and dropping empty optional fields', () => {
    const result = parseContactForm(
      validForm({ name: '  Jane Shopper  ', phone: '   ', orderNumber: '' }),
    )
    expect(result).toEqual({
      ok: true,
      data: {
        name: 'Jane Shopper',
        email: 'jane@example.com',
        topic: 'order',
        message: 'Hi! When will my order arrive?',
        phone: undefined,
        orderNumber: undefined,
      },
    })
  })

  it('reads FormData the same way as a plain object', () => {
    expect(parseContactForm(asFormData(validForm()))).toEqual(parseContactForm(validForm()))
  })

  it.each([
    ['name', { name: '' }],
    ['email', { email: '' }],
    ['message', { message: '' }],
  ])('requires %s', (field, overrides) => {
    const result = parseContactForm(validForm(overrides))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(Object.keys(result.errors)).toEqual([field])
  })

  it.each(['jane', 'jane@gmail', 'jane @example.com', 'jane@@example.com'])(
    'rejects the email address %s',
    (email) => {
      const result = parseContactForm(validForm({ email }))
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.errors.email).toMatch(/doesn’t look quite right/)
    },
  )

  it('rejects text over the length limits', () => {
    const result = parseContactForm(
      validForm({
        name: 'x'.repeat(CONTACT_LIMITS.name + 1),
        phone: '1'.repeat(CONTACT_LIMITS.phone + 1),
        orderNumber: 'A'.repeat(CONTACT_LIMITS.orderNumber + 1),
        message: 'y'.repeat(CONTACT_LIMITS.message + 1),
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(['message', 'name', 'orderNumber', 'phone'])
    }
  })

  it('asks for a longer message when it is too short to act on', () => {
    const result = parseContactForm(validForm({ message: 'hi' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.message).toMatch(/a little more/)
  })

  it('only accepts topics from the list, and defaults a missing one', () => {
    const bad = parseContactForm(validForm({ topic: 'DROP TABLE' }))
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.topic).toBeDefined()

    const missing = parseContactForm(validForm({ topic: '' }))
    expect(missing.ok && missing.data.topic).toBe('other')
  })

  it('returns what the shopper typed, so the form can be refilled', () => {
    const result = parseContactForm(validForm({ email: 'not-an-email' }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.values.name).toBe('Jane Shopper')
      expect(result.values.email).toBe('not-an-email')
      expect(result.values.message).toBe('Hi! When will my order arrive?')
    }
  })
})

describe('SlidingWindowRateLimiter', () => {
  it('allows `limit` actions per window, then refuses with a retry time', () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 2, windowMs: 60_000 })
    expect(limiter.consume('ip', 0).allowed).toBe(true)
    expect(limiter.consume('ip', 10_000).allowed).toBe(true)

    const refused = limiter.consume('ip', 20_000)
    expect(refused.allowed).toBe(false)
    // The first action (at 0) expires at 60 000, 40 s after "now".
    expect(refused.retryAfterMs).toBe(40_000)
  })

  it('slides: a slot frees up exactly when the oldest action leaves the window', () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 2, windowMs: 60_000 })
    limiter.consume('ip', 0)
    limiter.consume('ip', 30_000)
    expect(limiter.consume('ip', 59_999).allowed).toBe(false)
    expect(limiter.consume('ip', 60_000).allowed).toBe(true)
    // The action at 30 000 still counts until 90 000.
    expect(limiter.consume('ip', 60_001).allowed).toBe(false)
  })

  it('counts each key separately', () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 60_000 })
    expect(limiter.consume('a', 0).allowed).toBe(true)
    expect(limiter.consume('b', 0).allowed).toBe(true)
    expect(limiter.consume('a', 1).allowed).toBe(false)
  })

  it('refund gives a slot back', () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 60_000 })
    limiter.consume('ip', 5)
    limiter.refund('ip', 5)
    expect(limiter.consume('ip', 6).allowed).toBe(true)
  })

  it('uses the injected clock when no time is passed', () => {
    let time = 0
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 1000, clock: () => time })
    expect(limiter.consume('ip').allowed).toBe(true)
    expect(limiter.consume('ip').allowed).toBe(false)
    time = 1000
    expect(limiter.consume('ip').allowed).toBe(true)
  })

  it('forgets keys whose actions have all expired, and caps the number of keys', () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 3 })
    for (const key of ['a', 'b', 'c', 'd', 'e']) limiter.consume(key, 0)
    expect(limiter.size).toBeLessThanOrEqual(3)

    // Long after the window, using any key sweeps out the expired ones.
    limiter.consume('z', 10_000)
    expect(limiter.size).toBe(1)
  })
})

describe('spam traps and client IP', () => {
  it('flags a filled-in honeypot, a missing or odd timestamp, and too-fast or stale forms', () => {
    expect(checkSpamTraps(validForm(), NOW)).toBeNull()
    expect(
      checkSpamTraps(
        validForm({ [CONTACT_SPAM_TRAPS.honeypotField]: 'https://spam.example' }),
        NOW,
      ),
    ).toBe('honeypot')
    expect(checkSpamTraps(validForm({ [CONTACT_SPAM_TRAPS.startedAtField]: '' }), NOW)).toBe(
      'missing-timestamp',
    )
    expect(checkSpamTraps(validForm({ [CONTACT_SPAM_TRAPS.startedAtField]: '1e12' }), NOW)).toBe(
      'missing-timestamp',
    )
    expect(
      checkSpamTraps(validForm({ [CONTACT_SPAM_TRAPS.startedAtField]: String(NOW - 1000) }), NOW),
    ).toBe('too-fast')
    expect(
      checkSpamTraps(validForm({ [CONTACT_SPAM_TRAPS.startedAtField]: String(NOW + 60_000) }), NOW),
    ).toBe('too-fast')
    expect(
      checkSpamTraps(
        validForm({
          [CONTACT_SPAM_TRAPS.startedAtField]: String(NOW - CONTACT_SPAM_TRAPS.maxAgeMs - 1),
        }),
        NOW,
      ),
    ).toBe('too-old')
  })

  it('reads the first X-Forwarded-For address, then X-Real-IP, else "unknown"', () => {
    const headers = (values: Record<string, string>) => new Headers(values)
    expect(clientIpFromHeaders(headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }))).toBe(
      '203.0.113.7',
    )
    expect(clientIpFromHeaders(headers({ 'x-real-ip': '2001:DB8::1' }))).toBe('2001:db8::1')
    expect(clientIpFromHeaders(headers({}))).toBe('unknown')
    expect(clientIpFromHeaders(headers({ 'x-forwarded-for': 'a'.repeat(500) })).length).toBe(64)
  })
})

describe('submitContactMessage', () => {
  let limiter: SlidingWindowRateLimiter

  beforeEach(async () => {
    limiter = createContactRateLimiter()
    const payload = await getPayloadClient()
    await payload.delete({ collection: 'contact-messages', where: { id: { exists: true } } })
  })

  it('saves a valid message with status "new"', async () => {
    const result = await submitContactMessage(asFormData(validForm()), {
      ip: '203.0.113.1',
      now: NOW,
      limiter,
    })
    expect(result).toMatchObject({
      status: 'success',
      name: 'Jane Shopper',
      email: 'jane@example.com',
    })

    const payload = await getPayloadClient()
    const { docs } = await payload.find({ collection: 'contact-messages' })
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      name: 'Jane Shopper',
      email: 'jane@example.com',
      topic: 'order',
      orderNumber: 'A-1001',
      status: 'new',
    })
  })

  it('returns field errors and the typed values, and saves nothing, for invalid input', async () => {
    const result = await submitContactMessage(validForm({ email: 'nope' }), {
      ip: '203.0.113.1',
      now: NOW,
      limiter,
    })
    expect(result.status).toBe('invalid')
    if (result.status === 'invalid') {
      expect(result.errors.email).toBeDefined()
      expect(result.values.email).toBe('nope')
      // The spam-trap clock is handed back, so it keeps counting from page load.
      expect(result.startedAt).toBe(String(NOW - 10_000))
    }
    expect(await countMessages()).toBe(0)
  })

  it('reports success but saves nothing when a spam trap trips', async () => {
    const honeypot = await submitContactMessage(
      validForm({ [CONTACT_SPAM_TRAPS.honeypotField]: 'filled by a bot' }),
      { ip: '203.0.113.1', now: NOW, limiter },
    )
    const tooFast = await submitContactMessage(
      validForm({ [CONTACT_SPAM_TRAPS.startedAtField]: String(NOW - 500) }),
      { ip: '203.0.113.1', now: NOW, limiter },
    )
    expect(honeypot.status).toBe('success')
    expect(tooFast.status).toBe('success')
    expect(await countMessages()).toBe(0)
    // Trapped submissions don't use up the sender's rate limit either.
    expect(limiter.check('203.0.113.1', NOW).remaining).toBe(CONTACT_RATE_LIMIT.limit)
  })

  it(`refuses message ${CONTACT_RATE_LIMIT.limit + 1} from one address within the window`, async () => {
    for (let i = 0; i < CONTACT_RATE_LIMIT.limit; i++) {
      const result = await submitContactMessage(validForm(), {
        ip: '203.0.113.9',
        now: NOW + i,
        limiter,
      })
      expect(result.status).toBe('success')
    }

    const refused = await submitContactMessage(validForm(), {
      ip: '203.0.113.9',
      now: NOW + 100,
      limiter,
    })
    expect(refused.status).toBe('rate-limited')
    if (refused.status === 'rate-limited') expect(refused.values.name).toBe('Jane Shopper')

    // Someone else is unaffected, and the first sender can write again later.
    const other = await submitContactMessage(validForm(), {
      ip: '198.51.100.4',
      now: NOW + 100,
      limiter,
    })
    expect(other.status).toBe('success')
    const later = await submitContactMessage(validForm(), {
      ip: '203.0.113.9',
      now: NOW + CONTACT_RATE_LIMIT.windowMs + 1,
      limiter,
    })
    expect(later.status).toBe('success')

    expect(await countMessages()).toBe(CONTACT_RATE_LIMIT.limit + 2)
  })
})

describe('contact-messages access rules (REST API and admin)', () => {
  it('nobody can create a message through the API, not even an admin', async () => {
    const payload = await getPayloadClient()
    const data = {
      name: 'Bot',
      email: 'bot@example.com',
      topic: 'other' as const,
      message: 'Buy cheap followers now!!!',
      status: 'new' as const,
    }
    await expect(
      payload.create({ collection: 'contact-messages', data, overrideAccess: false }),
    ).rejects.toThrow()

    const admin = await payload.create({
      collection: 'users',
      data: { email: 'contact-admin@example.com', password: 'pw-test-1', roles: ['admin'] },
    })
    await expect(
      payload.create({ collection: 'contact-messages', data, overrideAccess: false, user: admin }),
    ).rejects.toThrow()
    await payload.delete({ collection: 'users', id: admin.id })
  })

  it('visitors cannot read messages; admins can', async () => {
    const payload = await getPayloadClient()
    await expect(
      payload.find({ collection: 'contact-messages', overrideAccess: false }),
    ).rejects.toThrow()

    const admin = await payload.create({
      collection: 'users',
      data: { email: 'contact-reader@example.com', password: 'pw-test-1', roles: ['admin'] },
    })
    const result = await payload.find({
      collection: 'contact-messages',
      overrideAccess: false,
      user: admin,
    })
    expect(Array.isArray(result.docs)).toBe(true)
    await payload.delete({ collection: 'users', id: admin.id })
  })
})
