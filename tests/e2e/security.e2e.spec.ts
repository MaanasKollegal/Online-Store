/**
 * Security headers and the Content Security Policy, checked against the real
 * server in a real browser.
 *
 * - Every response carries the fixed headers from next.config.ts.
 * - Pages carry a CSP with a fresh nonce, every <script> Next.js writes has
 *   that nonce, and the browser reports no CSP violations while a shopper
 *   browses and while the admin works. A violation here means the policy in
 *   src/lib/security/csp.ts is blocking something the site needs (or the site
 *   started loading something new: add it to the policy deliberately).
 *
 * The rest of the e2e suite also runs with the CSP enforced, so if it ever
 * blocked the scripts that make buttons work, the shopping journey tests
 * would fail too.
 *
 * Rate limits are covered by tests/int/security-headers.int.spec.ts, not
 * here: tripping one would also block the other e2e tests' requests.
 */
import { expect, test, type APIResponse, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'

import { BASE } from '../helpers/baseURL'
import { login } from '../helpers/login'
import { cleanupTestUser, seedTestUser } from '../helpers/seedUser'

/** Its own login, so this file never interferes with the admin spec's. */
const securityUser = {
  email: 'e2e-security@example.com',
  password: 'e2e-security-password',
  roles: ['admin'] as ('admin' | 'customer')[],
}

/** Headers every response must have, whatever it is. */
function expectFixedHeaders(response: APIResponse | null) {
  expect(response, 'response').not.toBeNull()
  const headers = response!.headers()
  expect(headers['strict-transport-security']).toContain('max-age=')
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['x-frame-options']).toBe('SAMEORIGIN')
  expect(headers['referrer-policy']).toBeTruthy()
  expect(headers['permissions-policy']).toContain('camera=()')
  expect(headers['cross-origin-opener-policy']).toBe('same-origin')
  expect(headers['x-powered-by']).toBeUndefined()
}

/**
 * Records CSP violations the browser reports on this page, from every
 * document it loads. The listener is added with addInitScript, which the CSP
 * does not apply to.
 */
async function recordViolations(page: Page): Promise<string[]> {
  const violations: string[] = []
  await page.exposeFunction('__reportCspViolation', (text: string) => violations.push(text))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { __reportCspViolation: (text: string) => void })
        .__reportCspViolation
      report(
        `${event.violatedDirective} blocked ${event.blockedURI || '(inline)'} on ${location.pathname}`,
      )
    })
  })
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })
  return violations
}

test.describe('Security headers', () => {
  test('storefront pages have the fixed headers and a nonce-based CSP', async ({ request }) => {
    const response = await request.get(`${BASE}/`)
    expectFixedHeaders(response)

    const csp = response.headers()['content-security-policy']
    expect(csp).toContain("frame-ancestors 'self'")
    expect(csp).toContain("object-src 'none'")
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
    expect(nonce, 'nonce in CSP').toBeTruthy()

    // Every <script> tag in the HTML carries this request's nonce.
    const html = await response.text()
    const scripts = html.match(/<script\b[^>]*>/g) ?? []
    expect(scripts.length).toBeGreaterThan(0)
    for (const tag of scripts) expect(tag).toContain(`nonce="${nonce}"`)

    // A second request gets a different nonce.
    const again = await request.get(`${BASE}/`)
    expect(again.headers()['content-security-policy']).not.toBe(csp)
  })

  test('the API has the fixed headers, no CSP and stays out of search engines', async ({
    request,
  }) => {
    const response = await request.get(`${BASE}/api/products?limit=1`)
    expect(response.status()).toBe(200)
    expectFixedHeaders(response)
    expect(response.headers()['content-security-policy']).toBeUndefined()
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow')
  })

  test('admin pages have a CSP and stay out of search engines', async ({ request }) => {
    const response = await request.get(`${BASE}/admin/login`)
    expectFixedHeaders(response)
    const csp = response.headers()['content-security-policy']
    expect(csp).toContain("'strict-dynamic'")
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow')

    // Inline scripts without a nonce (Payload's theme script, which this
    // request gets because it sends no Sec-CH-Prefers-Color-Scheme hint, like
    // Firefox and Safari) must be allowed by a hash in the policy.
    const html = await response.text()
    for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const hash = createHash('sha256').update(match[1]).digest('base64')
      expect(csp).toContain(`'sha256-${hash}'`)
    }
  })

  test('order pages are private: not indexed, no referrer to other sites', async ({ request }) => {
    const response = await request.get(`${BASE}/orders/not-a-real-token`)
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow')
    expect(response.headers()['referrer-policy']).toBe('same-origin')
  })
})

test.describe('Content Security Policy in the browser', () => {
  test.beforeAll(async () => {
    await seedTestUser(securityUser)
  })

  test.afterAll(async () => {
    await cleanupTestUser(securityUser)
  })

  test('browsing the store triggers no CSP violations', async ({ page }) => {
    const violations = await recordViolations(page)

    await page.goto(BASE)
    await expect(page.locator('header')).toBeVisible()

    // Open a product from the home page (client-side navigation via <Link>).
    const productLink = page.locator('a[href^="/products/"]').first()
    if (await productLink.count()) {
      await productLink.click()
      await expect(page).toHaveURL(/\/products\//)
      await expect(page.locator('h1')).toBeVisible()
    }

    await page.goto(`${BASE}/search?q=a`)
    await page.goto(`${BASE}/cart`)
    await page.goto(`${BASE}/this-page-does-not-exist`)

    expect(violations).toEqual([])
  })

  test('working in the admin triggers no CSP violations', async ({ page }) => {
    const violations = await recordViolations(page)

    await login({ page, user: securityUser })
    await page.goto(`${BASE}/admin/collections/products`)
    await expect(page.locator('h1', { hasText: 'Products' }).first()).toBeVisible()

    // The upload form previews the chosen photo from a blob: URL.
    await page.goto(`${BASE}/admin/collections/media/create`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'preview-only.png',
      mimeType: 'image/png',
      // 1×1 transparent PNG; never saved.
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        'base64',
      ),
    })
    // The preview <img> loads from blob: (allowed by img-src).
    await expect(page.locator('img[src^="blob:"]').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit Image' })).toBeVisible()

    await page.goto(`${BASE}/admin/globals/site-settings`)
    await expect(page.locator('input[name="storeName"]')).toBeVisible()

    expect(violations).toEqual([])
  })
})
