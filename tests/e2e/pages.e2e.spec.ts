/**
 * Info pages in a real browser (`npm run test:e2e`): the footer and header
 * links, the FAQ accordion, the draft-text notice and the 404 for unknown
 * one-segment URLs (which now reach the [slug] route instead of the catch-all).
 *
 * Most checks need the starter pages from `npm run seed` (Delivery, Returns,
 * FAQ, Contact, Privacy, Terms). Each test skips itself, with a hint, when the
 * page it needs isn't published, so the suite still passes on an empty store.
 */
import { expect, test, type Page } from '@playwright/test'

const BASE = 'http://localhost:3000'

/** Open a page and skip the test if it doesn't exist (not seeded / unpublished). */
async function openOrSkip(page: Page, path: string) {
  const response = await page.goto(`${BASE}${path}`)
  test.skip(response?.status() === 404, `${path} isn't published: run \`npm run seed\`.`)
}

test.describe('Info pages', () => {
  for (const path of ['/delivery', '/returns', '/faq']) {
    test(`footer Help link opens ${path}`, async ({ page }) => {
      await page.goto(BASE)
      const link = page.getByRole('contentinfo').locator(`a[href="${path}"]`)
      test.skip((await link.count()) === 0, `No footer link to ${path}: run \`npm run seed\`.`)

      // The link text is the page title, which is also the page's <h1>.
      const title = (await link.first().textContent())?.trim() ?? ''
      await link.first().click()
      await expect(page).toHaveURL(`${BASE}${path}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    })
  }

  for (const path of ['/privacy', '/terms']) {
    test(`footer legal link opens ${path}`, async ({ page }) => {
      await page.goto(BASE)
      const link = page
        .getByRole('contentinfo')
        .getByRole('list', { name: 'Legal' })
        .locator(`a[href="${path}"]`)
      test.skip((await link.count()) === 0, `No legal link to ${path}: run \`npm run seed\`.`)

      const title = (await link.textContent())?.trim() ?? ''
      await link.click()
      await expect(page).toHaveURL(`${BASE}${path}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    })
  }

  test('FAQ questions open on click', async ({ page }) => {
    await openOrSkip(page, '/faq')
    const items = page.locator('main details')
    test.skip((await items.count()) === 0, 'The FAQ page has no questions yet.')

    const first = items.first()
    await expect(first).toHaveJSProperty('open', false)
    await first.locator('summary').click()
    await expect(first).toHaveJSProperty('open', true)
    // The answer is now visible below the question.
    await expect(first.locator('.rich-text')).toBeVisible()
  })

  test('a starter page shows the draft notice and highlights placeholders', async ({ page }) => {
    await openOrSkip(page, '/delivery')
    const notice = page.getByRole('note').filter({ hasText: 'Draft text' })
    // The owner unticks "Contains placeholder text" once the page is rewritten.
    test.skip((await notice.count()) === 0, 'Delivery is no longer marked as placeholder text.')

    await expect(notice).toBeVisible()
    // Marks inside the page text itself, not just the example in the notice.
    await expect(page.locator('main .rich-text mark.placeholder-mark').first()).toBeVisible()
  })

  test('the main menu links to the Contact page', async ({ page }) => {
    await page.goto(BASE)
    const contact = page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Contact', exact: true })
    await expect(contact).toBeVisible()
    await expect(contact).toHaveAttribute('href', '/contact')
  })

  test('an unknown one-segment URL shows the store 404 page', async ({ page }) => {
    const response = await page.goto(`${BASE}/no-such-page`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('link', { name: 'Back to the shop' })).toBeVisible()
  })

  test('an unknown multi-segment URL still shows the store 404 page', async ({ page }) => {
    const response = await page.goto(`${BASE}/no-such-page/at-all`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('link', { name: 'Back to the shop' })).toBeVisible()
  })
})
