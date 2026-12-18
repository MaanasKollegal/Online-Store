import { rmSync } from 'node:fs'

/** Runs once before all integration tests: start from an empty test database. */
export default function setup() {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`online-store.test.db${suffix}`, { force: true })
  }
}
