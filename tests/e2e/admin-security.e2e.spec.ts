/**
 * Admin security, checked in a real browser and over real HTTP (see
 * docs/SECURITY-ADMIN.md). In CI these run against the production server
 * (`next start`), which matters here: production is where the allowed-origins
 * check is switched on and where error messages go through the production
 * error formatter.
 *
 * Uses its own throwaway admin so it can't disturb the other admin tests.
 */
import { expect, test, type Page } from '@playwright/test'

import { BASE } from '../helpers/baseURL'
import { login } from '../helpers/login'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'

const securityUser = { ...testUser, email: 'e2e-security-admin@example.com' }

test.describe('Admin security', () => {
  let page: Page

  test.beforeAll(async ({ browser }) => {
    await seedTestUser(securityUser)
    page = await (await browser.newContext()).newPage()
    // Logging in and using the admin at all proves the login cookie is
    // accepted from the site's own address (the `csrf` allowlist in production).
    await login({ page, user: securityUser })
  })

  test.afterAll(async () => {
    await cleanupTestUser(securityUser)
  })

  test('a weak new password is refused, and the admin says why', async () => {
    await page.goto(`${BASE}/admin/account`)
    // Wait for the page to finish loading: typing before React has hydrated
    // the form loses keystrokes.
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: /change password/i }).click()
    await page.locator('#field-password').pressSequentially('Password2024!')
    // The admin updates its form state on the server a moment after typing
    // stops (a POST to the page itself); pressing Save before that finishes
    // sends nothing. Wait for it, then save and wait for the API's answer.
    const formStateUpdated = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/admin/account'),
    )
    await page.locator('#field-confirm-password').pressSequentially('Password2024!')
    await formStateUpdated

    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/api/users/'),
    )
    await page.getByRole('button', { name: 'Save' }).click()
    expect((await saved).status()).toBe(400)

    // The reason from src/lib/auth/passwordPolicy.ts appears in the error toast.
    await expect(page.getByText(/This password is too common/)).toBeVisible()
  })

  test('GraphQL is switched off and Checkout settings are private', async ({ request }) => {
    const graphql = await request.post(`${BASE}/api/graphql`, {
      data: { query: '{ __typename }' },
    })
    expect(graphql.status()).toBe(404)

    const settings = await request.get(`${BASE}/api/globals/checkout-settings`)
    expect(settings.status()).toBe(403)
  })
})
