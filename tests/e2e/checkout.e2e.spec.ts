/**
 * The whole shopping journey in a real browser: product page → bag →
 * checkout → order page, plus the admin side of the resulting order.
 *
 * The tests add their own throwaway products and pickup option to your
 * local database (tests/helpers/shopData.ts) and delete them, and any
 * orders they placed, afterwards. They run one after another in this file
 * because later steps build on the bag and order from earlier ones.
 */
import { expect, test, type Page } from '@playwright/test'

import { BASE } from '../helpers/baseURL'
import { login } from '../helpers/login'
import { getTestPayload } from '../helpers/payload'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'
import {
  acceptingOrders,
  createShopData,
  deleteShopData,
  E2E_EMAIL,
  stockOf,
  type ShopData,
} from '../helpers/shopData'

test.describe.configure({ mode: 'serial' })

let data: ShopData
let page: Page
let orderUrl = ''

test.beforeAll(async ({ browser }) => {
  data = await createShopData()
  // One page (one cookie jar) for the whole journey, like a real shopper.
  page = await (await browser.newContext()).newPage()
})

test.afterAll(async () => {
  await page.context().close()
  await deleteShopData(data)
})

const bagLink = () => page.getByRole('link', { name: /^Bag,/ })

/** Change only the disposable $12 product, keeping a previous amount on file. */
async function setTestPriceEnabled(enabled: boolean) {
  const payload = await getTestPayload()
  await payload.update({
    collection: 'products',
    id: data.product.id,
    data: {
      _status: 'published',
      priceInUSD: 1200,
      priceInUSDEnabled: enabled,
      compareAtPriceInUSD: enabled ? null : 1500,
    },
  })
}

test.describe('Shopping journey', () => {
  test('an empty bag shows the empty state, and checkout sends you back to it', async () => {
    await page.goto(`${BASE}/cart`)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag is empty' })).toBeVisible()
    await page.goto(`${BASE}/checkout`)
    await expect(page).toHaveURL(/\/cart$/)
  })

  test('a sold-out product cannot be added', async () => {
    await page.goto(`${BASE}/products/${data.soldOut.slug}`)
    await expect(page.getByRole('button', { name: 'Sold out' })).toBeDisabled()
  })

  test('disabling a price blocks a stale add and removes old offers', async ({ page: shopper }) => {
    await shopper.goto(`${BASE}/products/${data.product.slug}`)
    const add = shopper.getByRole('button', { name: 'Add to bag' })
    await expect(add).toBeEnabled()
    try {
      await setTestPriceEnabled(false)
      await add.click()
      await expect(shopper.getByRole('button', { name: 'Unavailable' })).toBeDisabled()
      await expect(shopper.getByRole('link', { name: 'Bag, empty' })).toBeVisible()
      const details = shopper.getByRole('heading', { level: 1 }).locator('..')
      await expect(details).not.toContainText(/\$12\.00|\$15\.00|In stock|Only \d+ left/)
      await expect(add).toHaveCount(0)

      await shopper.goto(`${BASE}/search?q=${encodeURIComponent(data.product.title)}`)
      const card = shopper.locator(`main article a[href="/products/${data.product.slug}"]`)
      await expect(card).toContainText('Unavailable')
      await expect(card).not.toContainText(/\$|Sale/)
    } finally {
      await setTestPriceEnabled(true)
    }
  })

  test('an old quantity control cannot increase an unpriced item', async ({ page: shopper }) => {
    await shopper.goto(`${BASE}/products/${data.product.slug}`)
    await shopper.getByRole('button', { name: 'Add to bag' }).click()
    await shopper.getByRole('link', { name: 'Bag, 1 item' }).click()
    const increase = shopper.getByRole('button', { name: `One more ${data.product.title}` })
    await expect(increase).toBeEnabled()
    try {
      await setTestPriceEnabled(false)
      await increase.click()
      await expect(shopper.getByRole('heading', { name: 'Your bag is empty' })).toBeVisible()
    } finally {
      await setTestPriceEnabled(true)
    }
  })

  test('adding to the bag updates the header count', async () => {
    await page.goto(`${BASE}/products/${data.product.slug}`)
    await expect(bagLink()).toHaveAccessibleName('Bag, empty')
    await page.getByRole('button', { name: 'Add to bag' }).click()
    await expect(page.getByText(`Added 1 × ${data.product.title} to your bag.`)).toBeVisible()
    await expect(bagLink()).toHaveAccessibleName('Bag, 1 item')
  })

  test('the bag changes quantities and totals with server-side prices', async () => {
    await page.goto(`${BASE}/cart`)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag' })).toBeVisible()
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$12.00')

    await page.getByRole('button', { name: `One more ${data.product.title}` }).click()
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$24.00')
    await expect(bagLink()).toHaveAccessibleName('Bag, 2 items')
  })

  test('mobile shoppers can check the total before the order button', async () => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    const phone = await page.context().newPage()
    const payload = await getTestPayload()
    const method = await payload.create({
      collection: 'delivery-methods',
      data: {
        name: `E2E shipping ${data.product.id}`,
        type: 'shipping',
        active: true,
        fee: 800,
        allowedStates: ['OR'],
      },
    })
    try {
      await phone.setViewportSize({ width: 320, height: 660 })
      await phone.goto(`${BASE}/checkout`)
      const summary = phone.getByRole('complementary', { name: 'Order summary' })
      const submit = phone.locator('button[form="checkout-form"]')
      await phone.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
      await expect(summary).toContainText('Free')
      await expect(submit).toContainText('$24.00')
      expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      )
      expect(await summary.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
        await submit.evaluate((el) => el.getBoundingClientRect().top),
      )
      // Changing the destination must not silently confirm a fee-free order.
      const shipping = phone.getByRole('radio', { name: new RegExp(method.name) })
      await expect(shipping).toBeEnabled()
      await shipping.check()
      await expect(submit).toContainText('$32.00')
      const state = phone.getByRole('combobox', { name: 'State' })
      await expect(state).toHaveValue('')
      await state.selectOption('CA')
      await expect(shipping).toBeDisabled()
      await expect(summary).toContainText('Pending')
      await expect(submit).toHaveText('Review delivery options')
      await submit.click()
      await expect(phone.locator('input[name="deliveryMethod"]:enabled').first()).toBeFocused()
      // A hidden, previously typed address must not trap shoppers in pickup.
      await phone.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
      await expect(state).toBeHidden()
      await expect(shipping).toBeEnabled()
      await shipping.click()
      await expect(state).toBeVisible()
      await state.selectOption('OR')
      await expect(shipping).toBeChecked()
      await expect(summary).not.toContainText('Pending')
      await expect(submit).toContainText('$32.00')
    } finally {
      await payload.delete({ collection: 'delivery-methods', id: method.id })
      await phone.close()
    }
  })

  test('a bag edited in another tab must be reviewed before ordering', async ({ browser }) => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    const context = await browser.newContext()
    try {
      await context.addCookies(await page.context().cookies())
      const checkout = await context.newPage()
      await checkout.goto(`${BASE}/checkout`)
      await checkout.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
      await checkout.getByRole('textbox', { name: /Full name/ }).fill('Test Shopper')
      await checkout.getByRole('textbox', { name: /Phone/ }).fill('415 555 0199')
      await checkout.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()

      const other = await context.newPage()
      await other.goto(`${BASE}/cart`)
      await other.getByRole('button', { name: `One fewer ${data.product.title}` }).click()
      await expect(other.getByTestId('cart-subtotal')).toHaveText('$12.00')

      await checkout.getByRole('button', { name: 'Place order · $24.00' }).click()
      const alert = checkout.locator('#checkout-message')
      await expect(alert).toContainText('Your bag changed')
      await expect(alert).toBeFocused()
      await alert.getByRole('link', { name: 'Review your bag' }).click()
      await expect(checkout.getByTestId('cart-subtotal')).toHaveText('$12.00')
      expect(await stockOf(data.product.id)).toBe(5)
    } finally {
      await context.close()
    }
  })

  test('an empty checkout also posts and shows errors without JavaScript', async ({ browser }) => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    const context = await browser.newContext({ javaScriptEnabled: false })
    try {
      await context.addCookies(await page.context().cookies())
      const plain = await context.newPage()
      await plain.goto(`${BASE}/checkout`)
      await plain.locator('button[form="checkout-form"]').click()
      await expect(plain.getByText('Enter your email address.')).toBeVisible()
      await expect(plain.getByText('Enter your name.')).toBeVisible()
    } finally {
      await context.close()
    }
  })

  test('checkout shows what is missing when the form is sent empty', async () => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    await page.getByRole('link', { name: 'Checkout' }).click()
    await expect(page).toHaveURL(/\/checkout$/)
    await page.getByRole('button', { name: /^Place order/ }).click()
    // The form checks itself (noValidate turns off the browser's bubbles),
    // shows a message under each missing field and focuses the first one.
    await expect(page.getByText('Enter your email address.')).toBeVisible()
    await expect(page.getByText('Enter your name.')).toBeVisible()
    await expect(page.getByRole('textbox', { name: /Email/ })).toBeFocused()
  })

  test('placing an order empties the bag and shows the order page', async () => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    await page.goto(`${BASE}/checkout`)
    await page.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
    await page.getByRole('textbox', { name: /Full name/ }).fill('Test Shopper')
    await page.getByRole('textbox', { name: /Phone/ }).fill('415 555 0199')
    await page.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
    // Pickup needs no address, so those fields go away.
    await expect(page.getByRole('textbox', { name: /Street address/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'Place order · $24.00' }).click()
    await expect(page).toHaveURL(/\/orders\/[\w-]{43}\?placed=1$/)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your order is placed' }),
    ).toBeVisible()
    await expect(page.getByText('E2E test pickup: ring the bell.')).toBeVisible()
    await expect(bagLink()).toHaveAccessibleName('Bag, empty')
    orderUrl = page.url().replace('?placed=1', '')

    // Two were bought, so two came off the stock of five.
    expect(await stockOf(data.product.id)).toBe(3)
  })

  test('the order page is private: a wrong link is a 404', async () => {
    test.skip(!orderUrl, 'No order was placed.')
    const response = await page.goto(`${BASE}/orders/${'x'.repeat(43)}`)
    expect(response?.status()).toBe(404)
    // The real link still works and no longer says "placed" in the heading.
    await page.goto(orderUrl)
    await expect(page.getByRole('heading', { level: 1, name: /^Order #\d+$/ })).toBeVisible()
  })
})

test.describe('Managing the order in the admin', () => {
  let admin: Page

  // Its own login, so the admin smoke tests (running in parallel with the
  // shared e2e admin) can't log this one out by deleting that account.
  const ordersAdmin = { ...testUser, email: 'e2e-orders-admin@example.com' }

  test.beforeAll(async ({ browser }) => {
    await seedTestUser(ordersAdmin)
    admin = await (await browser.newContext()).newPage()
    await login({ page: admin, user: ordersAdmin })
  })

  test.afterAll(async () => {
    await admin.context().close()
    await cleanupTestUser(ordersAdmin)
  })

  test('the dashboard shows the orders overview', async () => {
    await admin.goto(`${BASE}/admin`)
    await expect(admin.getByRole('heading', { name: 'Orders at a glance' })).toBeVisible()
  })

  test('moving the order to Preparing is recorded and shown to the customer', async () => {
    test.skip(!orderUrl, 'No order was placed.')
    await admin.goto(
      `${BASE}/admin/collections/orders?where[customerEmail][equals]=${encodeURIComponent(E2E_EMAIL)}`,
    )
    await admin.locator('table tbody tr a').first().click()
    await expect(admin.getByText('Items & totals', { exact: true })).toBeVisible()

    // Status is a react-select: open it, pick the option, save.
    await admin.locator('#field-status').click()
    await admin.getByRole('option', { name: 'Preparing', exact: true }).click()
    await admin.getByRole('button', { name: 'Save' }).click()
    await expect(admin.getByText(/updated successfully/i)).toBeVisible()

    await admin.getByText('History', { exact: true }).click()
    await expect(admin.getByText(/Status: New → Preparing/).first()).toBeVisible()

    await page.goto(orderUrl)
    // Customers see their own wording for each status (src/lib/orders/status.ts).
    await expect(page.getByLabel('Order status')).toContainText('Being prepared')
  })
})

test('without scripts, review delivery and confirm the correct total before placing an order', async ({
  browser,
}) => {
  test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 320, height: 720 },
  })
  const payload = await getTestPayload()
  const method = await payload.create({
    collection: 'delivery-methods',
    data: {
      name: `E2E Oregon ${data.product.id}`,
      type: 'shipping',
      active: true,
      fee: 800,
      allowedStates: ['OR'],
    },
  })
  try {
    const plain = await context.newPage()
    const stock = await stockOf(data.product.id)
    await plain.goto(`${BASE}/products/${data.product.slug}`)
    await plain.getByRole('button', { name: 'Add to bag' }).click()
    await expect(plain.getByRole('link', { name: 'Bag, 1 item' })).toBeVisible()
    await plain.goto(`${BASE}/checkout`)
    const submit = plain.locator('button[form="checkout-form"]')
    const shipping = plain.getByRole('radio', { name: new RegExp(method.name) })
    await expect(submit).toHaveText('Review order')
    await shipping.check()
    await plain.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
    await plain.getByRole('textbox', { name: /Full name/ }).fill('Test Shopper')
    await plain.getByRole('textbox', { name: /Phone/ }).fill('415 555 0199')
    await plain.getByRole('textbox', { name: /Street address/ }).fill('1 Main St')
    await plain.getByRole('textbox', { name: /City/ }).fill('Portland')
    await plain.getByRole('textbox', { name: /ZIP code/ }).fill('97201')
    const state = plain.getByRole('combobox', { name: 'State' })
    await state.selectOption('CA')
    await submit.click()
    await expect(plain.locator('#deliveryMethod-error')).toHaveText('Only delivers to OR.')
    await expect(shipping).toBeEnabled()
    await state.selectOption('OR')
    await submit.click()
    await expect(plain.getByRole('status').filter({ hasText: 'Review your total' })).toBeVisible()
    await expect(submit).toHaveText('Place order · $20.00')
    await expect(plain.getByRole('complementary')).toContainText('$8.00')
    await expect(plain.getByRole('complementary')).toContainText(method.name)
    await expect(state).toHaveValue('OR')
    expect(await stockOf(data.product.id)).toBe(stock)
    // A changed option requires a fresh review, even on the confirmation post.
    await plain.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
    await submit.click()
    await expect(submit).toHaveText('Place order · $12.00')
    await expect(plain.getByRole('complementary')).toContainText('Free')
    await expect(plain.getByRole('complementary')).toContainText(data.pickup.name)
    expect(await stockOf(data.product.id)).toBe(stock)
    await submit.click()
    await expect(plain).toHaveURL(/\/orders\/[\w-]{43}\?placed=1$/)
    expect(await stockOf(data.product.id)).toBe(Number(stock) - 1)
  } finally {
    await context.close()
    await payload.delete({ collection: 'delivery-methods', id: method.id })
  }
})
