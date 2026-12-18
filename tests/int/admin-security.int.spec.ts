/**
 * Admin login and access security (docs/SECURITY-ADMIN.md).
 *
 * Three layers, from cheapest to most realistic:
 *
 *   1. The pure rules: password policy and the .env-driven settings
 *      (src/lib/auth/passwordPolicy.ts, src/lib/auth/serverSettings.ts).
 *   2. Real HTTP requests through Payload's REST handler. `handleEndpoints`
 *      is the function behind src/app/(payload)/api/[...slug]/route.ts, so a
 *      `Request` sent to it goes through exactly what a browser's request
 *      would: cookie and header parsing, `req.payloadAPI = 'REST'`, hooks,
 *      access rules and the JSON error format. No server needs to be running.
 *   3. An access matrix over EVERY collection and global in the config, for
 *      a logged-out visitor and for a logged-in "customer". It fails when a
 *      new collection is added without access rules (Payload's default lets
 *      any logged-in user do anything), so it guards future work too.
 */
import config from '@payload-config'
import { GRAPHQL_POST } from '@payloadcms/next/routes'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { User } from '@/payload-types'
import { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/auth/passwordPolicy'
import {
  checkPayloadSecret,
  firstAdminSignupAllowed,
  passwordResetEmailHTML,
  passwordResetURL,
  requirePayloadSecret,
  sessionCookieSecure,
  trustedAdminOrigins,
} from '@/lib/auth/serverSettings'

// A password that passes every rule, used wherever a test needs a valid one.
const STRONG = 'river-lamp-cactus-42'
const BASE = 'http://localhost:3000'

let payload: Payload

/** Send one HTTP request through Payload's REST handler and return the Response. */
function rest(
  method: string,
  path: string,
  {
    body,
    token,
    headers = {},
  }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  return handleEndpoints({
    config,
    request: new Request(`${BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `JWT ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  })
}

/** Log in over REST and return the token (or the failed Response). */
async function login(email: string, password: string) {
  const response = await rest('POST', '/api/users/login', { body: { email, password } })
  const json = (await response.json()) as { token?: string; message?: string; errors?: unknown }
  return { response, json, token: json.token }
}

/**
 * The top-level message of the first error in a Payload REST error body:
 * `{ errors: [{ message }] }`. That's the part a production server always
 * sends and the admin shows in its error toast (see enforcePasswordPolicy).
 */
function firstMessage(json: unknown): string {
  return (json as { errors?: { message?: string }[] }).errors?.[0]?.message ?? ''
}

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// -----------------------------------------------------------------------------
// 1. Pure rules
// -----------------------------------------------------------------------------

describe('password policy', () => {
  it.each([
    ['a random passphrase', 'river-lamp-cactus-42'],
    ['a sentence with spaces', 'correct horse battery staple'],
    ['a password-manager password', 'Xk9#mQ2!vL8@pR'],
    ['non-English letters', 'contraseña segura 9'],
    ['a common word inside a longer passphrase', 'dragon-fly-sunset-42'],
  ])('accepts %s', (_label, password) => {
    expect(checkPassword(password, { email: 'owner@shop.example' })).toBeNull()
  })

  it.each([
    ['too short', 'abc', /at least 12/],
    ['11 characters', 'k7#mQ2!vL8@', /at least 12/],
    ['a common password with digits and a symbol', 'Password2024!', /too common/],
    ['look-alike swaps', 'P@ssw0rd2024!', /too common/],
    ['a swapped first letter', '@dmin12345678', /too common/],
    ['padding on both ends', '1password1111', /too common/],
    ['a common word typed twice', 'admin-admin-12', /too common/],
    ['a store word', 'MyStore2024!!', /too common/],
    ['a keyboard row', 'qwertyuiop12', /run of keys/],
    ['counting', '123456789012', /run of keys/],
    ['the alphabet', 'Abcdefgh2024', /run of keys/],
    ['one character repeated', 'aaaaaaaaaaaa', /same few characters/],
    ['two characters alternating', 'abababababab', /same few characters/],
    ['digits only', '839201746583', /Include some letters/],
  ])('refuses %s', (_label, password, message) => {
    expect(checkPassword(password)).toMatch(message)
  })

  it('refuses passwords containing the email, its first part or the name', () => {
    const owner = { email: 'maria.lopez@shop.example', name: 'Maria Lopez' }
    expect(checkPassword('maria.lopez@shop.example!', owner)).toMatch(/email address or name/)
    expect(checkPassword('Lopez-family-2024', owner)).toMatch(/email address or name/)
    expect(checkPassword('tacos-for-MARIA-99', owner)).toMatch(/email address or name/)
    // Name pieces shorter than 4 characters are ignored, so "Al" doesn't
    // block every password containing "al".
    expect(checkPassword('vital-glass-orbit-7', { name: 'Al Ng' })).toBeNull()
  })

  it('caps the length and counts emoji as one character', () => {
    expect(checkPassword('x7#'.repeat(50))).toMatch(`at most ${PASSWORD_MAX_LENGTH}`)
    // 11 emoji are 22 UTF-16 code units but 11 characters: still too short.
    const elevenEmoji = '🌵🍋🦜🌊🎈🧵💎🍯🪴🥑🐝'
    expect(elevenEmoji.length).toBe(22)
    expect(checkPassword(elevenEmoji)).toMatch(`at least ${PASSWORD_MIN_LENGTH}`)
  })

  it('refuses a missing password', () => {
    expect(checkPassword(undefined)).toMatch(/enter a password/)
    expect(checkPassword('')).toMatch(/enter a password/)
  })
})

describe('server settings from .env', () => {
  it('rejects a missing, placeholder or short PAYLOAD_SECRET', () => {
    expect(checkPayloadSecret(undefined)).toMatch(/not set/)
    expect(checkPayloadSecret('replace-with-a-long-random-string')).toMatch(/placeholder/)
    expect(checkPayloadSecret('YOUR_SECRET_HERE')).toMatch(/placeholder/)
    expect(checkPayloadSecret('short-secret')).toMatch(/too short/)
    expect(checkPayloadSecret('ci-only-secret-not-used-anywhere-else')).toBeNull()
    expect(checkPayloadSecret('a'.repeat(64))).toBeNull()
  })

  it('stops a production server with a bad secret but only warns in development', () => {
    expect(() =>
      requirePayloadSecret({
        NODE_ENV: 'production',
        PAYLOAD_SECRET: 'replace-with-a-long-random-string',
      }),
    ).toThrow(/placeholder.*randomBytes/s)

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(requirePayloadSecret({ NODE_ENV: 'development', PAYLOAD_SECRET: 'short' })).toBe('short')
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/too short/))
    warn.mockRestore()

    const good = 'f'.repeat(64)
    expect(requirePayloadSecret({ NODE_ENV: 'production', PAYLOAD_SECRET: good })).toBe(good)
  })

  it('marks the login cookie Secure only for an https site', () => {
    expect(sessionCookieSecure({ NEXT_PUBLIC_SERVER_URL: 'https://shop.example' })).toBe(true)
    expect(sessionCookieSecure({ NEXT_PUBLIC_SERVER_URL: 'http://localhost:3000' })).toBe(false)
    expect(sessionCookieSecure({})).toBe(false)
    expect(sessionCookieSecure({ NEXT_PUBLIC_SERVER_URL: 'not a url' })).toBe(false)
  })

  it('builds the allowed-origins list in production only', () => {
    expect(trustedAdminOrigins({ NODE_ENV: 'development', NEXT_PUBLIC_SERVER_URL: BASE })).toEqual(
      [],
    )

    expect(
      trustedAdminOrigins({
        NODE_ENV: 'production',
        NEXT_PUBLIC_SERVER_URL: 'https://shop.example/',
      }),
    ).toEqual(['https://shop.example'])

    // localhost and 127.0.0.1 are used interchangeably, so both are allowed.
    expect(
      trustedAdminOrigins({
        NODE_ENV: 'production',
        NEXT_PUBLIC_SERVER_URL: 'http://localhost:3000',
      }),
    ).toEqual(['http://localhost:3000', 'http://127.0.0.1:3000'])

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      trustedAdminOrigins({
        NODE_ENV: 'production',
        NEXT_PUBLIC_SERVER_URL: 'https://shop.example',
        ADMIN_EXTRA_ORIGINS: ' https://www.shop.example/admin , not a url,http://192.168.1.20:3000',
      }),
    ).toEqual(['https://shop.example', 'https://www.shop.example', 'http://192.168.1.20:3000'])
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Ignoring "not a url"/))

    // No address at all: empty list (Payload then skips the check) plus a warning.
    warn.mockClear()
    expect(trustedAdminOrigins({ NODE_ENV: 'production' })).toEqual([])
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/NEXT_PUBLIC_SERVER_URL is not set/))
    warn.mockRestore()
  })

  it('allows the first-admin signup screen in development, or in production when switched on', () => {
    expect(firstAdminSignupAllowed({ NODE_ENV: 'development' })).toBe(true)
    expect(firstAdminSignupAllowed({ NODE_ENV: 'test' })).toBe(true)
    expect(firstAdminSignupAllowed({ NODE_ENV: 'production' })).toBe(false)
    expect(
      firstAdminSignupAllowed({ NODE_ENV: 'production', ALLOW_FIRST_ADMIN_SIGNUP: 'yes' }),
    ).toBe(false)
    expect(
      firstAdminSignupAllowed({ NODE_ENV: 'production', ALLOW_FIRST_ADMIN_SIGNUP: 'true' }),
    ).toBe(true)
  })

  it('builds password-reset links from the configured address, never the Host header', () => {
    const env = { NEXT_PUBLIC_SERVER_URL: 'https://shop.example' }
    expect(passwordResetURL('abc123', env)).toBe('https://shop.example/admin/reset/abc123')
    // The token is URL-encoded and the HTML escaped, whatever it contains.
    expect(passwordResetURL('a/b?c', env)).toBe('https://shop.example/admin/reset/a%2Fb%3Fc')
    const html = passwordResetEmailHTML('tok"<x>', env)
    expect(html).toContain('href="https://shop.example/admin/reset/tok%22%3Cx%3E"')
    expect(html).not.toContain('<x>')
  })
})

// -----------------------------------------------------------------------------
// 2. Real REST requests
// -----------------------------------------------------------------------------

describe('REST: first admin signup', () => {
  beforeAll(async () => {
    // Start from a database with no users, like a brand-new install.
    await payload.delete({ collection: 'users', where: { id: { exists: true } } })
  })

  it('is closed on a production server', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const response = await rest('POST', '/api/users/first-register', {
      body: { email: 'stranger@example.com', password: STRONG },
    })
    expect(response.status).toBe(403)
    expect(firstMessage(await response.json())).toMatch(
      /turned off on a live server.*npm run seed/s,
    )
    expect((await payload.count({ collection: 'users' })).totalDocs).toBe(0)
  })

  it('refuses a weak password even when the screen is open', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ALLOW_FIRST_ADMIN_SIGNUP', 'true')
    const response = await rest('POST', '/api/users/first-register', {
      body: { email: 'owner@example.com', password: 'abc' },
    })
    expect(response.status).toBe(400)
    expect(firstMessage(await response.json())).toMatch(/at least 12/)
    expect((await payload.count({ collection: 'users' })).totalDocs).toBe(0)
  })

  it('creates the owner as an admin with a strong password (development)', async () => {
    const response = await rest('POST', '/api/users/first-register', {
      body: { email: 'owner@example.com', password: STRONG },
    })
    expect(response.status).toBe(200)
    const { user } = (await response.json()) as { user: User }
    expect(user.roles).toContain('admin')
  })

  it('stays closed once a user exists, even in development', async () => {
    const response = await rest('POST', '/api/users/first-register', {
      body: { email: 'second@example.com', password: STRONG },
    })
    expect(response.status).toBe(403)
  })
})

describe('REST: logins, passwords and sessions', () => {
  let admin: User
  let adminToken: string
  let customer: User
  let customerToken: string

  beforeAll(async () => {
    await payload.delete({ collection: 'users', where: { id: { exists: true } } })
    // Created with the Local API, which the password rules skip on purpose.
    admin = await payload.create({
      collection: 'users',
      data: { email: 'admin@example.com', password: STRONG, roles: ['admin'] },
    })
    customer = await payload.create({
      collection: 'users',
      data: { email: 'shopper@example.com', password: STRONG, roles: ['customer'] },
    })
    adminToken = (await login(admin.email, STRONG)).token!
    customerToken = (await login(customer.email, STRONG)).token!
    expect(adminToken).toBeTruthy()
    expect(customerToken).toBeTruthy()
  })

  it('sets an httpOnly, SameSite=Lax login cookie (Secure only on https)', async () => {
    const { response } = await login(admin.email, STRONG)
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/payload-token=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    // The tests run without an https NEXT_PUBLIC_SERVER_URL.
    expect(cookie).not.toMatch(/;\s*Secure/i)
  })

  it('makes login tokens expire after 2 hours', async () => {
    const { json } = await login(admin.email, STRONG)
    const { exp } = json as { exp: number }
    const hours = (exp * 1000 - Date.now()) / 3_600_000
    expect(hours).toBeGreaterThan(1.9)
    expect(hours).toBeLessThanOrEqual(2)
  })

  it('refuses a weak new password from the admin, with the reason on the password field', async () => {
    const response = await rest('PATCH', `/api/users/${admin.id}`, {
      token: adminToken,
      body: { password: 'admin@example.com-2024' },
    })
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(JSON.stringify(body)).toContain('"path":"password"')
    expect(firstMessage(body)).toMatch(/email address or name/)
    // The old password still works.
    expect((await login(admin.email, STRONG)).token).toBeTruthy()
  })

  it('accepts a strong new password and keeps name-only edits working', async () => {
    const changed = await rest('PATCH', `/api/users/${admin.id}`, {
      token: adminToken,
      body: { password: 'violet-harbor-tunnel-88' },
    })
    expect(changed.status).toBe(200)
    // Changing the password ends other sessions, so log in again.
    adminToken = (await login(admin.email, 'violet-harbor-tunnel-88')).token!
    const renamed = await rest('PATCH', `/api/users/${admin.id}`, {
      token: adminToken,
      body: { name: 'Store owner' },
    })
    expect(renamed.status).toBe(200)
  })

  it('applies the rules to an admin adding a user', async () => {
    const weak = await rest('POST', '/api/users', {
      token: adminToken,
      body: { email: 'helper@example.com', password: 'welcome123456', roles: ['admin'] },
    })
    expect(weak.status).toBe(400)
    expect(firstMessage(await weak.json())).toMatch(/too common/)
  })

  it('applies the rules to password resets, checking the email of the account being reset', async () => {
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email: customer.email },
      disableEmail: true,
    })
    const weak = await rest('POST', '/api/users/reset-password', {
      body: { token, password: 'shopper-is-me-2024' },
    })
    expect(weak.status).toBe(400)
    expect(firstMessage(await weak.json())).toMatch(/email address or name/)

    const strong = await rest('POST', '/api/users/reset-password', {
      body: { token, password: 'amber-forest-violin-31' },
    })
    expect(strong.status).toBe(200)
    customerToken = (await login(customer.email, 'amber-forest-violin-31')).token!
  })

  it('locks an account after 5 wrong passwords, even against the right one', async () => {
    const victim = await payload.create({
      collection: 'users',
      data: { email: 'locked@example.com', password: STRONG, roles: ['admin'] },
    })
    for (let attempt = 1; attempt <= 5; attempt++) {
      const { response } = await login(victim.email, `wrong-guess-number-${attempt}`)
      expect(response.status).toBe(401)
    }
    const { response, json } = await login(victim.email, STRONG)
    expect(response.status).toBe(401)
    expect(JSON.stringify(json)).toMatch(/locked/i)

    const stored = (await payload.db.findOne({
      collection: 'users',
      where: { id: { equals: victim.id } },
    })) as { lockUntil?: string }
    const minutes = (new Date(stored.lockUntil!).getTime() - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(14)
    expect(minutes).toBeLessThanOrEqual(15)
  })

  it('has GraphQL switched off', async () => {
    expect(payload.config.graphQL.disable).toBe(true)
    // The handler behind src/app/(payload)/api/graphql/route.ts answers 404.
    const response = await GRAPHQL_POST(config)(
      new Request(`${BASE}/api/graphql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${adminToken}` },
        body: JSON.stringify({ query: '{ Users { docs { email } } }' }),
      }),
    )
    expect(response.status).toBe(404)
  })

  it("keeps Checkout settings (with the owner's alert email) admin-only", async () => {
    expect((await rest('GET', '/api/globals/checkout-settings')).status).toBe(403)
    expect(
      (await rest('GET', '/api/globals/checkout-settings', { token: customerToken })).status,
    ).toBe(403)
    expect(
      (await rest('GET', '/api/globals/checkout-settings', { token: adminToken })).status,
    ).toBe(200)
    // Site settings are the public storefront text and stay readable.
    expect((await rest('GET', '/api/globals/site-settings')).status).toBe(200)
  })

  it('keeps orders and product draft history away from customer logins', async () => {
    expect((await rest('GET', '/api/orders', { token: customerToken })).status).toBe(403)
    expect((await rest('GET', '/api/products/versions', { token: customerToken })).status).toBe(403)
    expect((await rest('GET', '/api/orders', { token: adminToken })).status).toBe(200)
    expect((await rest('GET', '/api/products/versions', { token: adminToken })).status).toBe(200)
  })

  it('ignores the login cookie on requests from websites not on the allowed list', async () => {
    // In production payload.config.ts fills `csrf` from NEXT_PUBLIC_SERVER_URL
    // (trustedAdminOrigins); tests run in development, where it's empty. Set
    // it for this test to check that Payload honours the list.
    const original = payload.config.csrf
    payload.config.csrf = ['https://shop.example']
    try {
      const cookie = `payload-token=${adminToken}`
      const fromShop = await rest('GET', '/api/globals/checkout-settings', {
        headers: { Cookie: cookie, Origin: 'https://shop.example' },
      })
      const fromElsewhere = await rest('GET', '/api/globals/checkout-settings', {
        headers: { Cookie: cookie, Origin: 'https://evil.example' },
      })
      expect(fromShop.status).toBe(200)
      expect(fromElsewhere.status).toBe(403)
    } finally {
      payload.config.csrf = original
    }
  })
})

describe('REST: hidden collections stay hidden', () => {
  beforeAll(async () => {
    await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
    await payload.delete({ collection: 'categories', where: { id: { exists: true } } })
    const shown = await payload.create({
      collection: 'categories',
      data: { title: 'On sale now', slug: 'on-sale-now', visible: true },
    })
    const hidden = await payload.create({
      collection: 'categories',
      data: { title: 'Secret launch', slug: 'secret-launch', visible: false },
    })
    for (const [slug, category] of [
      ['shown-item', shown.id],
      ['hidden-item', hidden.id],
    ] as const) {
      await payload.create({
        collection: 'products',
        data: { title: slug, slug, category, _status: 'published', priceInUSD: 100 },
      })
    }
  })

  it('lists only visible collections and their products to visitors', async () => {
    const categories = (await (await rest('GET', '/api/categories')).json()) as {
      docs: { slug: string }[]
    }
    expect(categories.docs.map((c) => c.slug)).toEqual(['on-sale-now'])

    const products = (await (await rest('GET', '/api/products?depth=0')).json()) as {
      docs: { slug: string }[]
    }
    expect(products.docs.map((p) => p.slug)).toEqual(['shown-item'])
  })
})

// -----------------------------------------------------------------------------
// 3. Access matrix over every collection and global
// -----------------------------------------------------------------------------

/**
 * What a logged-out visitor may READ through the API: the public catalog and
 * storefront text. Everything else must be refused (or, for these, filtered
 * by a `Where` rule such as "published only").
 */
const PUBLIC_READ = new Set([
  'categories',
  'media',
  'products',
  'delivery-methods',
  'site-settings',
])

/**
 * Collections excluded from the write checks below, and why:
 *   - carts, addresses: unused plugin collections that the plugin opens to
 *     guests/logged-in users. Being closed by the checkout security PR (it
 *     owns src/plugins.ts). Remove them from this list once that merges.
 *   - payload-preferences, payload-locked-documents, payload-migrations,
 *     payload-kv: Payload's internal collections. Preferences are per-user
 *     by design; migrations have no REST endpoints at all; the rest are
 *     limited to admin-panel users by Payload itself.
 */
const NOT_CHECKED = new Set([
  'carts',
  'addresses',
  'payload-preferences',
  'payload-locked-documents',
  'payload-migrations',
  'payload-kv',
])

describe('access matrix', () => {
  let customer: User

  beforeAll(async () => {
    customer = await payload.create({
      collection: 'users',
      data: { email: `matrix-${Date.now()}@example.com`, password: STRONG, roles: ['customer'] },
    })
  })

  afterAll(async () => {
    await payload.delete({ collection: 'users', where: { email: { like: 'matrix-' } } })
  })

  /** Payload's Forbidden error, so a test can't pass because of a validation error instead. */
  const FORBIDDEN = /not allowed to perform this action/

  const people = () => [
    { who: 'a visitor', user: undefined },
    { who: 'a customer login', user: customer },
  ]

  it('lets nobody but admins create documents in any collection', async () => {
    for (const { slug } of payload.config.collections) {
      if (NOT_CHECKED.has(slug)) continue
      for (const { who, user } of people()) {
        await expect(
          payload.create({
            collection: slug as never,
            data: {} as never,
            overrideAccess: false,
            user,
          }),
          `${who} creating in ${slug}`,
        ).rejects.toThrow(FORBIDDEN)
      }
    }
  })

  it('lets visitors and customers read only the public collections', async () => {
    for (const { slug } of payload.config.collections) {
      if (NOT_CHECKED.has(slug) || PUBLIC_READ.has(slug)) continue
      for (const { who, user } of people()) {
        // Users: a customer may read their own account, and nobody else's.
        if (slug === 'users' && user) {
          const { docs } = await payload.find({ collection: 'users', overrideAccess: false, user })
          expect(
            docs.map((doc) => doc.id),
            'customer reading users',
          ).toEqual([user.id])
          continue
        }
        await expect(
          payload.find({ collection: slug as never, overrideAccess: false, user }),
          `${who} reading ${slug}`,
        ).rejects.toThrow(FORBIDDEN)
      }
    }
  })

  it('lets visitors and customers read only the public globals, and change none', async () => {
    for (const { slug } of payload.config.globals) {
      for (const { who, user } of people()) {
        if (!PUBLIC_READ.has(slug)) {
          await expect(
            payload.findGlobal({ slug: slug as never, overrideAccess: false, user }),
            `${who} reading ${slug}`,
          ).rejects.toThrow(FORBIDDEN)
        }
        await expect(
          payload.updateGlobal({
            slug: slug as never,
            data: {} as never,
            overrideAccess: false,
            user,
          }),
          `${who} changing ${slug}`,
        ).rejects.toThrow(FORBIDDEN)
      }
    }
  })
})
