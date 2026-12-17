import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

/**
 * Integration tests (`npm run test:int`).
 *
 * They run against their own SQLite file, never your store's database:
 * tests/globalSetup.ts deletes `online-store.test.db` before each run, and
 * Payload recreates the tables on startup (dev "push" mode).
 */
export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    // Payload runs in Node. A future React component test can opt in to a
    // browser-like DOM with a `// @vitest-environment jsdom` comment at its top.
    environment: 'node',
    globalSetup: ['./tests/globalSetup.ts'],
    setupFiles: ['./vitest.setup.ts'],
    include: ['tests/int/**/*.int.spec.ts'],
    // Values here win over .env (dotenv never overwrites variables already set).
    // TEST_DATABASE_URL lets two test runs use separate files at the same time
    // (e.g. `TEST_DATABASE_URL=file:./online-store.test-b.db npm run test:int`).
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'file:./online-store.test.db',
      PAYLOAD_SECRET: 'test-only-secret-not-used-anywhere-else',
    },
    // All test files share one SQLite file, so run them one at a time.
    fileParallelism: false,
    // Starting Payload (and pushing the schema) takes a few seconds the first time.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
})
