import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import 'dotenv/config'

import { BASE, E2E_PORT } from './tests/helpers/baseURL'

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /*
   * One test file at a time. The tests write to the same SQLite file as the
   * dev server (test logins, throwaway products, orders), and SQLite lets
   * only one process write at once: parallel workers failed with
   * "SQLITE_BUSY: database is locked".
   */
  workers: 1,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    // baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  webServer: {
    // Reuses a dev server already running on the port; otherwise starts one.
    command: `npm run dev -- --port ${E2E_PORT}`,
    reuseExistingServer: true,
    url: BASE,
    // The first compile of the storefront and admin can take a while.
    timeout: 180_000,
  },
})
