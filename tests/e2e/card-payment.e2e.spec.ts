/**
 * Card payments at checkout (Phase 3), in a real browser.
 *
 * These tests need the server to have a Stripe key, because the card option
 * is only offered when STRIPE_SECRET_KEY is set (src/lib/payments/stripe/
 * config.ts). Without one they are skipped, so a fresh clone and CI still
 * pass. To run them, start the dev server with your own *test* key first:
 *
 *     STRIPE_SECRET_KEY=sk_test_... npm run dev     (then npm run test:e2e)
 *
 * The browser never pays: Stripe's hosted page is Stripe's to test. What is
 * checked here is our side of it:
 *
 *   - the checkout shows the choice and the button changes with it;
 *   - placing a card order saves it, holds the stock, and either sends the
 *     shopper to checkout.stripe.com (a real test key) or, when Stripe can't
 *     be reached or rejects the key, lands on the order page with a notice
 *     and a "Pay now" button instead of losing the order.
 *
 * Paying, webhooks, expiry and refunds are covered with a fake Stripe in
 * tests/int/stripe.int.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test'

import { BASE } from '../helpers/baseURL'
import {
  acceptingOrders,
  createShopData,
  deleteShopData,
  E2E_EMAIL,
  setPaymentOptions,
  stockOf,
  type PaymentOptionsSetting,
  type ShopData,
} from '../helpers/shopData'

test.describe.configure({ mode: 'serial' })

let data: ShopData
let page: Page
let previousSetting: PaymentOptionsSetting = 'pay_later'

test.beforeAll(async ({ browser }) => {
  data = await createShopData()
  previousSetting = await setPaymentOptions('card_or_pay_later')
  page = await (await browser.newContext()).newPage()
})

test.afterAll(async () => {
  await page.context().close()
  await setPaymentOptions(previousSetting)
  await deleteShopData(data)
})

const cardOption = () => page.getByRole('radio', { name: /Pay by card now/ })
const payLaterOption = () => page.getByRole('radio', { name: /Pay after ordering/ })

test.describe('Paying by card', () => {
  test('the checkout offers card or pay-after-ordering', async () => {
    test.skip(!(await acceptingOrders()), 'Orders are paused in Checkout settings.')
    await page.goto(`${BASE}/products/${data.product.slug}`)
    await page.getByRole('button', { name: 'Add to bag' }).click()
    await expect(page.getByText(`Added 1 × ${data.product.title} to your bag.`)).toBeVisible()

    await page.goto(`${BASE}/checkout`)
    await expect(page.getByRole('heading', { name: /Payment$/ })).toBeVisible()
    test.skip(
      (await cardOption().count()) === 0,
      'The server has no Stripe key, so card payments are hidden. See docs/STRIPE.md.',
    )

    // Card comes first and is picked by default.
    await expect(cardOption()).toBeChecked()
    await expect(page.getByRole('button', { name: 'Continue to payment · $12.00' })).toBeVisible()

    await payLaterOption().check()
    await expect(page.getByRole('button', { name: 'Place order · $12.00' })).toBeVisible()

    await cardOption().check()
    await expect(page.getByRole('button', { name: 'Continue to payment · $12.00' })).toBeVisible()
  })

  test('an unavailable payment method refreshes before another attempt', async () => {
    test.skip((await cardOption().count()) === 0, 'Card payments are not offered.')
    const shopper = await page.context().newPage()
    try {
      await shopper.goto(`${BASE}/checkout`)
      await shopper.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
      await shopper.getByRole('textbox', { name: /Full name/ }).fill('Test Shopper')
      await shopper.getByRole('textbox', { name: /Phone/ }).fill('415 555 0199')
      await shopper.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
      await setPaymentOptions('pay_later')
      await shopper.getByRole('button', { name: 'Continue to payment · $12.00' }).click()
      await expect(shopper.locator('#checkout-message')).toContainText('Payment options changed')
      await expect(shopper.getByRole('button', { name: 'Place order · $12.00' })).toBeVisible()
      await expect(shopper.locator('input[name="paymentMethod"]')).toHaveValue('manual')
      await expect(shopper.getByRole('textbox', { name: /Email/ })).toHaveValue(E2E_EMAIL)
      expect(await stockOf(data.product.id)).toBe(5)
    } finally {
      await setPaymentOptions('card_or_pay_later')
      await shopper.close()
    }
  })

  test('without scripts a change of payment is reviewed even when the amount stays the same', async ({
    browser,
  }) => {
    test.skip((await cardOption().count()) === 0, 'Card payments are not offered.')
    const context = await browser.newContext({ javaScriptEnabled: false })
    try {
      await context.addCookies(await page.context().cookies())
      const plain = await context.newPage()
      await plain.goto(`${BASE}/checkout`)
      await plain.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
      await plain.getByRole('textbox', { name: /Full name/ }).fill('Test Shopper')
      await plain.getByRole('textbox', { name: /Phone/ }).fill('415 555 0199')
      await plain.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()
      await plain.getByRole('button', { name: 'Review order' }).click()
      await expect(plain.getByRole('complementary')).toContainText('Card')
      await plain.getByRole('radio', { name: /Pay after ordering/ }).check()
      await plain.getByRole('button', { name: 'Continue to payment · $12.00' }).click()
      await expect(plain.getByRole('complementary')).toContainText('After ordering')
      await expect(plain.getByRole('button', { name: 'Place order · $12.00' })).toBeVisible()
      expect(await stockOf(data.product.id)).toBe(5)
    } finally {
      await context.close()
    }
  })

  test('a card order is saved before Stripe opens, and can be paid later', async () => {
    test.skip((await cardOption().count()) === 0, 'Card payments are not offered.')
    // If Stripe can't be reached, the server gives up after its own timeout
    // and one retry (about 30 s, src/lib/payments/stripe/client.ts).
    test.setTimeout(90_000)
    await page.getByRole('textbox', { name: /Email/ }).fill(E2E_EMAIL)
    await page.getByRole('textbox', { name: /Full name/ }).fill('Card Shopper')
    // Pickup and local delivery need a phone number to arrange the handover.
    await page.getByRole('textbox', { name: /Phone/ }).fill('415 555 0123')
    await page.getByRole('radio', { name: new RegExp(data.pickup.name) }).check()

    await page.getByRole('button', { name: 'Continue to payment · $12.00' }).click()
    await page.waitForURL(
      (url) =>
        url.hostname === 'checkout.stripe.com' ||
        (url.pathname.startsWith('/orders/') && url.searchParams.get('payment') === 'failed'),
      { timeout: 60_000 },
    )

    // Either way the order exists and holds one of the five in stock.
    expect(await stockOf(data.product.id)).toBe(4)

    if (new URL(page.url()).hostname === 'checkout.stripe.com') {
      // A real test key: Stripe's page is open. Nothing more to check here.
      return
    }

    // Stripe couldn't be reached (or refused the key): the order is kept.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your order is placed' }),
    ).toBeVisible()
    await expect(page.getByRole('status')).toContainText(
      "We couldn't open the card payment page just now",
    )
    await expect(page.getByLabel('Order status')).toContainText('Awaiting payment')
    await expect(page.getByRole('button', { name: 'Pay $12.00 now' })).toBeVisible()

    // "Pay now" tries Stripe again (src/app/(frontend)/orders/[token]/actions.ts).
    // Still unreachable here, so it comes back to the order page, this time
    // without the thank-you header.
    await page.getByRole('button', { name: 'Pay $12.00 now' }).click()
    await page.waitForURL(
      (url) =>
        url.hostname === 'checkout.stripe.com' ||
        (url.searchParams.get('payment') === 'failed' && !url.searchParams.has('placed')),
      { timeout: 60_000 },
    )
    if (new URL(page.url()).hostname === 'checkout.stripe.com') return
    await expect(page.getByRole('heading', { level: 1, name: /^Order #\d+$/ })).toBeVisible()
    await expect(page.getByRole('status')).toContainText(
      "We couldn't open the card payment page just now",
    )
    // Still one held, not two: retrying doesn't reserve stock again.
    expect(await stockOf(data.product.id)).toBe(4)
  })
})
