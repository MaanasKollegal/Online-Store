/**
 * Admin panel smoke tests. They create a throwaway admin login in your local
 * database before the tests and delete it afterwards.
 */
import { expect, test, type Page } from '@playwright/test'

import { BASE } from '../helpers/baseURL'
import { login } from '../helpers/login'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'

test.describe('Admin panel', () => {
  let page: Page

  test.beforeAll(async ({ browser }) => {
    await seedTestUser()
    page = await (await browser.newContext()).newPage()
    await login({ page, user: testUser })
  })

  test.afterAll(async () => {
    await cleanupTestUser()
  })

  test('opens the dashboard', async () => {
    await page.goto(`${BASE}/admin`)
    await expect(page.locator('span[title="Dashboard"]').first()).toBeVisible()
  })

  test('lists products', async () => {
    await page.goto(`${BASE}/admin/collections/products`)
    await expect(page.locator('h1', { hasText: 'Products' }).first()).toBeVisible()
  })

  test('opens the new product form', async () => {
    await page.goto(`${BASE}/admin/collections/products/create`)
    await expect(page.locator('input[name="title"]')).toBeVisible()
  })

  test('opens site settings', async () => {
    await page.goto(`${BASE}/admin/globals/site-settings`)
    await expect(page.locator('input[name="storeName"]')).toBeVisible()
  })
})
