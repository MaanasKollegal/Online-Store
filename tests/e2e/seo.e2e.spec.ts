/**
 * SEO files and tags in the running app (`npm run test:e2e`): robots.txt,
 * sitemap.xml, the generated share image, and the <head> tags and structured
 * data that search engines and link previews read.
 *
 * Uses Playwright's `request` fixture (plain HTTP, no browser) for the files,
 * and a page for the HTML. The product check is skipped when the store has
 * no products yet (run `npm run seed`).
 */
import { expect, test, type Page } from '@playwright/test'

const BASE = 'http://localhost:3000'

/** Every JSON-LD block on the page, parsed. */
const jsonLdBlocks = async (page: Page): Promise<Record<string, unknown>[]> => {
  const raw = await page.locator('script[type="application/ld+json"]').allTextContents()
  return raw.map((text) => JSON.parse(text) as Record<string, unknown>)
}

test.describe('SEO', () => {
  test('robots.txt points to the sitemap and blocks the admin', async ({ request }) => {
    const response = await request.get(`${BASE}/robots.txt`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('text/plain')
    const body = await response.text()
    // Unless this server runs with ALLOW_SEARCH_INDEXING=false (staging).
    test.skip(/Disallow: \/\s*$/m.test(body), 'Indexing is switched off on this server.')
    expect(body).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/)
    expect(body).toContain('Disallow: /admin')
    expect(body).toContain('Allow: /api/media/file/')
  })

  test('sitemap.xml lists the home page and the info pages', async ({ request }) => {
    const response = await request.get(`${BASE}/sitemap.xml`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('xml')
    const body = await response.text()
    expect(body).toContain('<urlset')
    expect(body).toMatch(/<loc>https?:\/\/[^<]+\/<\/loc>/) // the home page
    expect(body).toMatch(/<loc>[^<]+\/contact<\/loc>/)
    // Drafts and the admin never appear.
    expect(body).not.toContain('/admin')
  })

  test('the generated share card is a PNG', async ({ request }) => {
    const response = await request.get(`${BASE}/og-image`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('image/png')
    expect(response.headers()['cache-control']).toContain('max-age=3600')
  })

  test('the home page has link preview tags, a canonical URL and store data', async ({ page }) => {
    await page.goto(BASE)
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /.+/)
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /^https?:\/\//,
    )
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    )
    // The bare domain (Next.js writes the home page's canonical without the final "/").
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /^https?:\/\/[^/]+\/?$/,
    )

    const types = (await jsonLdBlocks(page)).map((block) => block['@type'])
    expect(types).toEqual(expect.arrayContaining(['OnlineStore', 'WebSite']))
  })

  test('search results are kept out of search engines', async ({ page }) => {
    await page.goto(`${BASE}/search?q=test`)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  })

  test('a product page has Product data with a USD price', async ({ page }) => {
    await page.goto(BASE)
    const productLinks = page.locator('main a[href^="/products/"]')
    test.skip((await productLinks.count()) === 0, 'No products yet: run `npm run seed`.')

    const href = await productLinks.first().getAttribute('href')
    await page.goto(`${BASE}${href}`)

    const blocks = await jsonLdBlocks(page)
    const product = blocks.find((block) => block['@type'] === 'Product')
    expect(product).toBeDefined()
    expect(product?.offers).toMatchObject({ priceCurrency: 'USD' })
    expect(blocks.some((block) => block['@type'] === 'BreadcrumbList')).toBe(true)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      new RegExp(`${href}$`),
    )
  })
})
