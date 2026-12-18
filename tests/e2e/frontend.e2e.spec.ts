/**
 * Storefront smoke tests in a real browser (`npm run test:e2e`).
 *
 * They run against the dev server and your local database, so they only
 * check things that hold for any catalog. Product-page checks are skipped
 * when the store has no products yet (run `npm run seed` first to cover them).
 */
import { expect, test } from '@playwright/test'

import { BASE } from '../helpers/baseURL'

test.describe('Storefront', () => {
  test('home page shows the header, navigation and footer', async ({ page }) => {
    await page.goto(BASE)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' }),
    ).toBeVisible()
    await expect(page.getByRole('contentinfo')).toContainText('Prices in USD')
  })

  test('search box opens the search page with the query', async ({ page }) => {
    await page.goto(BASE)
    const search = page.getByRole('search').first()
    await search.getByRole('searchbox').fill('chili')
    await search.getByRole('searchbox').press('Enter')
    await expect(page).toHaveURL(/\/search\?q=chili/)
    await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible()
  })

  test('unknown pages show the store 404 page', async ({ page }) => {
    const response = await page.goto(`${BASE}/this-page-does-not-exist`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('link', { name: 'Back to the shop' })).toBeVisible()
  })

  test('a product can be opened from its collection', async ({ page }) => {
    await page.goto(BASE)
    const collectionLinks = page.locator('a[href^="/shop/"]')
    test.skip((await collectionLinks.count()) === 0, 'No collections yet: run `npm run seed`.')

    await collectionLinks.first().click()
    await expect(page).toHaveURL(/\/shop\//)
    const productLinks = page.locator('main a[href^="/products/"]')
    test.skip((await productLinks.count()) === 0, 'This collection has no products yet.')

    const name = (await productLinks.first().locator('h3').textContent())?.trim() ?? ''
    await productLinks.first().click()
    await expect(page).toHaveURL(/\/products\//)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    // In stock: "Add to bag". Sold out: a disabled "Sold out" button. Already
    // as many in the bag as allowed: a link to the bag instead.
    // (tests/e2e/checkout.e2e.spec.ts covers adding to the bag in detail.)
    await expect(
      page
        .getByRole('button', { name: /^(Add to bag|Sold out)$/ })
        .or(page.getByRole('link', { name: /view (your )?bag/i }))
        .first(),
    ).toBeVisible()
  })
})
