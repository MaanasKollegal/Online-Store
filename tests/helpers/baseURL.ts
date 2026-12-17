/**
 * Where the e2e tests find the site. Defaults to the dev server on port 3000;
 * set E2E_PORT to run against another port (e.g. when port 3000 is busy):
 *
 *     E2E_PORT=3101 npm run test:e2e
 *
 * playwright.config.ts starts `next dev` on the same port if nothing is
 * listening there yet.
 */
export const E2E_PORT = Number(process.env.E2E_PORT) || 3000
export const BASE = `http://localhost:${E2E_PORT}`
