import { expect, test } from '@playwright/test'

import { BASE } from '../helpers/baseURL'

test.use({ viewport: { width: 320, height: 720 } })

test('repeated and long search terms fit the screen and offer visible collections', async ({
  page,
}) => {
  const term = 'x'.repeat(100)
  const response = await page.goto(`${BASE}/search?q=${term}&q=ignored`)
  expect(response?.ok()).toBe(true)
  const main = page.getByRole('main')
  await expect(main.getByRole('searchbox')).toHaveValue(term)
  await expect(main).toContainText('0 results')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  const menu = page.getByRole('navigation', { name: 'Main' })
  const categories = await menu.locator('a[href^="/shop/"]').allTextContents()
  if (categories.length) {
    const suggestions = main.getByRole('navigation', { name: 'Shop by collection' })
    await expect(suggestions.getByRole('link')).toHaveText(categories)
    await suggestions.getByRole('link').first().click()
    await expect(page).toHaveURL(/\/shop\//)
  }
})

test('expired pages recover and refining a search preserves the selected sort', async ({
  page,
}) => {
  const dress = await page.goto(`${BASE}/products/linen-wrap-dress`)
  test.skip(!dress?.ok(), 'Requires the sample linen dress.')
  await page.goto(`${BASE}/search?q=clothing&page=999&sort=price-asc`)
  await expect(page).toHaveURL(`${BASE}/search?q=clothing&sort=price-asc`)
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Linen Wrap Dress' })).toBeVisible()
  await main.getByRole('searchbox').fill('clothing   linen')
  await main.getByRole('button', { name: 'Search' }).click()
  await expect(main.getByRole('searchbox')).toHaveValue('clothing linen')
  await expect(main.getByRole('heading', { name: 'Linen Wrap Dress' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('sort')).toBe('price-asc')
})

test('keyboard users can explore sort options before applying a new order', async ({ page }) => {
  const collection = await page.goto(`${BASE}/shop/jewelry`)
  test.skip(
    !collection?.ok() || (await page.locator('main article').count()) < 2,
    'Requires sample jewelry.',
  )
  await page.goto(`${BASE}/search?q=jewelry&page=1`)
  const sort = page.getByRole('combobox', { name: 'Sort by' })
  await sort.press('ArrowDown')
  await sort.press('ArrowDown')
  await expect(sort).toHaveValue('price-desc')
  await expect(sort).toBeFocused()
  await expect(page).toHaveURL(`${BASE}/search?q=jewelry&page=1`)
  await page.keyboard.press('Tab')
  const apply = page.getByRole('button', { name: 'Apply' })
  await expect(apply).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`${BASE}/search?q=jewelry&sort=price-desc`)
  await expect(sort).toHaveValue('price-desc')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
