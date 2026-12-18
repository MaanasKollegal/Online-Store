import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import 'dotenv/config'

import { BASE, E2E_PORT } from './tests/helpers/baseURL'

/**
 * Playwright browser tests (`npm run test:e2e`).
 * See https://playwright.dev/docs/test-configuration.
 *
 * Two ways this runs:
 *
 * - **On your machine** (`CI` not set): Playwright reuses a dev server that is
 *   already running on the port, or starts `npm run dev` for you. Fast to
 *   iterate on, and it uses your own `.env` and database.
 *
 * - **In GitHub Actions** (`CI=true`, which GitHub sets on every runner): the
 *   workflow has already run `npm run seed` and `npm run build`, so Playwright
 *   starts the **production** server (`npm run start`). That tests what we
 *   would actually deploy, and pages load faster than in dev mode because
 *   nothing compiles on first visit. See `.github/workflows/ci.yml`.
 *
 *   To reproduce a CI run locally: `npm run build`, then
 *   `CI=true npm run test:e2e` (PowerShell: `$env:CI='true'; npm run test:e2e`).
 *
 * The port is 3000 unless E2E_PORT is set (tests/helpers/baseURL.ts).
 */
const isCI = !!process.env.CI

export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: isCI,
  /* Retry on CI only (a retry that passes is reported as "flaky", not hidden). */
  retries: isCI ? 2 : 0,
  /*
   * One test file at a time. The tests write to the same SQLite file as the
   * server (test logins, throwaway products, orders), and SQLite lets
   * only one process write at once: parallel workers failed with
   * "SQLITE_BUSY: database is locked".
   */
  workers: 1,
  /*
   * Reporters. Locally: the HTML report (opens automatically on failure).
   * On CI: `github` turns failures into annotations on the pull request's
   * "Files changed" tab, `list` prints each test to the job log, and `html`
   * writes playwright-report/, which the workflow uploads as an artifact
   * (never opened on CI, since nobody is there to look at it).
   */
  reporter: isCI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'html',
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
    // CI tests the production build (made by an earlier workflow step);
    // locally the dev server is quicker to get going.
    command: `npm run ${isCI ? 'start' : 'dev'} -- --port ${E2E_PORT}`,
    url: BASE,
    // Locally, reuse a server you already have running. On CI always start a
    // fresh one, so a stray process can never be tested by mistake.
    reuseExistingServer: !isCI,
    // The first compile of the storefront and admin (locally), or booting
    // Next.js + Payload on a Windows runner (CI), can take a while.
    timeout: 180_000,
    // Show the server's output in the CI log, which helps when a page 500s.
    stdout: isCI ? 'pipe' : 'ignore',
  },
})
