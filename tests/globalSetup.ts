import { rmSync } from 'node:fs'

/**
 * Runs once before all integration tests: start from an empty test database.
 *
 * The file is the one vitest.config.mts points DATABASE_URL at: the default
 * `online-store.test.db`, or TEST_DATABASE_URL if set (never your store's
 * `online-store.db`).
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL || 'file:./online-store.test.db'
  const file = url.replace(/^file:/, '')
  if (!/\.test[\w-]*\.db$/.test(file)) {
    throw new Error(`Refusing to delete "${file}": test database names must end in .test*.db`)
  }
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`${file}${suffix}`, { force: true })
  }
}
