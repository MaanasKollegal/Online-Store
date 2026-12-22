import { expect, test } from '@playwright/test'

import { BASE } from '../helpers/baseURL'

test.describe('Browsing on a phone', () => {
  test.use({ viewport: { width: 320, height: 660 }, hasTouch: true })

  test('home fits and the collection shortcut reaches every available category', async ({
    page,
  }) => {
    await page.goto(BASE)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    const menu = page.getByRole('navigation', { name: 'Main' })
    expect(
      await menu.locator('a').evaluateAll((links) =>
        links.every((link) => {
          const rect = link.getBoundingClientRect()
          return rect.x >= 0 && rect.right <= innerWidth && rect.height >= 44
        }),
      ),
    ).toBe(true)
    const categories = page.locator('nav[aria-label="Main"] a[href^="/shop/"]')
    const count = await categories.count()
    test.skip(count < 2, 'Needs multiple visible collections.')
    await page.getByRole('link', { name: 'Shop collections', exact: true }).tap()
    await expect(page.locator('#collections-heading')).toBeInViewport()
    await expect(page.locator('main section[aria-labelledby="collections-heading"] a')).toHaveCount(
      count,
    )
  })

  test('photo viewer keeps selection and returns focus on Escape', async ({ page }) => {
    await page.goto(BASE)
    const photo = page.locator('main article a:has(img)').first()
    test.skip(!(await photo.count()), 'Requires a visible product with a photo.')
    await photo.tap()
    const expand = page.getByRole('button', { name: /^Enlarge photo/ })
    await expand.tap()
    const viewer = page.getByRole('dialog', { name: /^Photos of/ })
    await expect(viewer).toBeVisible()
    await expect(viewer.getByRole('button', { name: 'Close photos' })).toBeFocused()
    await expect(viewer.locator('img')).toHaveJSProperty('complete', true)
    expect(
      await viewer.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth),
    ).toBeGreaterThan(0)
    const magnification = viewer.getByRole('button', { name: 'Double magnification' })
    await magnification.tap()
    await expect(magnification).toHaveAttribute('aria-pressed', 'true')
    const enlarged = viewer.getByRole('button', { name: 'Zoom out' })
    expect(await enlarged.evaluate((button) => button.clientWidth)).toBeGreaterThan(320)
    await enlarged.tap()
    await expect(magnification).toHaveAttribute('aria-pressed', 'false')
    const next = viewer.getByRole('button', { name: 'Next photo' })
    if (await next.count()) {
      await next.tap()
      await expect(viewer.getByRole('status')).toContainText('Photo 2 of')
      await page.keyboard.press('ArrowLeft')
      await expect(viewer.getByRole('status')).toContainText('Photo 1 of')
      await page.keyboard.press('ArrowRight')
    }
    await page.keyboard.press('Escape')
    await expect(viewer).toBeHidden()
    await expect(expand).toBeFocused()
    const second = page.getByRole('button', { name: 'Show photo 2', exact: true })
    if (await second.count()) await expect(second).toHaveAttribute('aria-pressed', 'true')
    await expand.tap()
    await viewer.getByRole('button', { name: 'Close photos' }).tap()
    await expect(viewer).toBeHidden()
  })

  test('keyboard zoom pans the photo without moving focus or changing photos', async ({ page }) => {
    const response = await page.goto(`${BASE}/products/linen-wrap-dress`)
    const second = page.getByRole('button', { name: 'Show photo 2', exact: true })
    test.skip(
      !response?.ok() || !(await second.count()),
      'Requires the sample dress with two photos.',
    )
    const opener = page.getByRole('button', { name: /^Enlarge photo/ })
    await opener.press('Enter')
    const viewer = page.getByRole('dialog')
    const zoom = viewer.getByRole('button', { name: 'Double magnification' })
    await zoom.press('Enter')
    await expect(zoom).toHaveAccessibleDescription(/arrow keys to pan/)
    const viewport = viewer.getByRole('button', { name: 'Zoom out' }).locator('..')
    const position = () => viewport.evaluate((area) => ({ x: area.scrollLeft, y: area.scrollTop }))
    const center = await position()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowUp')
    const moved = await position()
    expect(moved.x).toBeGreaterThan(center.x)
    expect(moved.y).toBeLessThan(center.y)
    await expect(viewer.getByRole('status')).toContainText('Photo 1 of')
    await expect(zoom).toBeFocused()
    await page.keyboard.press('Space')
    await expect(zoom).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('ArrowRight')
    await expect(viewer.getByRole('status')).toContainText('Photo 2 of')
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
  })

  test('swiping through a multi-photo product changes the visible photo', async ({ page }) => {
    const response = await page.goto(`${BASE}/products/linen-wrap-dress`)
    const second = page.getByRole('button', { name: 'Show photo 2', exact: true })
    test.skip(
      !response?.ok() || !(await second.count()),
      'Requires the sample dress with two photos.',
    )
    const opener = page.getByRole('button', { name: /^Enlarge photo/ })
    await opener.tap()
    const viewer = page.getByRole('dialog')
    const client = await page.context().newCDPSession(page)
    for (const [i, x] of [245, 190, 130, 80].entries()) {
      await client.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x, y: 300 }],
      })
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(viewer.getByRole('status')).toContainText('Photo 2 of')
    await page.keyboard.press('ArrowLeft')
    await expect(viewer.getByRole('status')).toContainText('Photo 1 of')
    await viewer.getByRole('button', { name: 'Next photo' }).tap()
    await page.keyboard.press('Escape')
    await expect(second).toHaveAttribute('aria-pressed', 'true')
  })
})
