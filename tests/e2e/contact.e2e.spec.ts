/**
 * Contact page and form in a real browser (`npm run test:e2e`).
 *
 * Sends one real message from e2e-contact@example.com and deletes it again
 * afterwards. The form refuses submissions sent less than 3 seconds after the
 * page loaded (a spam trap), so the success test waits that long first.
 */
import { expect, test } from '@playwright/test'

import { deleteE2EContactMessages, E2E_CONTACT_EMAIL } from '../helpers/contactMessages'

const BASE = 'http://localhost:3000'

test.describe('Contact page', () => {
  test.afterAll(async () => {
    await deleteE2EContactMessages()
  })

  test('the main menu leads to the Contact page', async ({ page }) => {
    await page.goto(BASE)
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Contact', exact: true })
      .click()
    await expect(page).toHaveURL(/\/contact$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Send us a message' })).toBeVisible()
  })

  test('an empty form shows an error summary and errors next to the fields', async ({ page }) => {
    await page.goto(`${BASE}/contact`)
    await page.getByRole('button', { name: /send message/i }).click()

    // The summary receives focus, so screen readers announce it.
    const summary = page.locator('#contact-form-problem')
    await expect(summary).toBeVisible()
    await expect(summary).toBeFocused()
    await expect(summary).toContainText('Please tell us your name.')
    await expect(page.getByLabel('Name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('#contact-email-error')).toBeVisible()
  })

  test('keeps what was typed after an error', async ({ page }) => {
    await page.goto(`${BASE}/contact`)
    await page.getByLabel('Name', { exact: true }).fill('Playwright Tester')
    await page.getByLabel('Email', { exact: true }).fill('not-an-email')
    await page
      .getByLabel('Message', { exact: true })
      .fill('Testing that my text survives an error.')
    await page.getByRole('button', { name: /send message/i }).click()

    await expect(page.locator('#contact-email-error')).toBeVisible()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Playwright Tester')
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('not-an-email')
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
      'Testing that my text survives an error.',
    )
  })

  test('a valid message is sent and thanked', async ({ page }) => {
    await page.goto(`${BASE}/contact?topic=product`)
    // The topic from the URL is preselected.
    await expect(page.getByLabel('What is it about?')).toHaveValue('product')

    await page.getByLabel('Name', { exact: true }).fill('Playwright Tester')
    await page.getByLabel('Email', { exact: true }).fill(E2E_CONTACT_EMAIL)
    await page
      .getByLabel('Message', { exact: true })
      .fill('Hello! This is an automated test message. Please ignore it.')

    // Spam trap: real people take more than 3 seconds to write a message.
    await page.waitForTimeout(3_500)
    await page.getByRole('button', { name: /send message/i }).click()

    const thanks = page.getByRole('status').filter({ hasText: 'Message sent' })
    await expect(thanks).toBeVisible()
    await expect(thanks).toContainText(E2E_CONTACT_EMAIL)
  })
})
