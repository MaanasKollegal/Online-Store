import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

/** The email address the e2e tests send Contact messages from. */
export const E2E_CONTACT_EMAIL = 'e2e-contact@example.com'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** True for SQLite's "another process is writing right now" error. */
const isDatabaseBusy = (error: unknown): boolean =>
  /SQLITE_BUSY|database is locked/i.test(
    `${error instanceof Error ? error.message : ''} ${String((error as { cause?: unknown })?.cause ?? '')}`,
  )

/**
 * Deletes the messages the e2e tests sent, so they don't pile up in the
 * admin's inbox (Customers → Messages) of your local store.
 *
 * Why the retries: this runs in the TEST process while the web server (a
 * second process) may be writing to the same SQLite file for another test.
 * SQLite allows one writer at a time and answers SQLITE_BUSY to the other, so
 * the delete is simply tried again a moment later. If the database stays busy,
 * a warning is printed instead of failing the run: a leftover test message is
 * harmless, and the test that sent it has already passed.
 */
export async function deleteE2EContactMessages(): Promise<void> {
  const payload = await getPayload({ config })
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await payload.delete({
        collection: 'contact-messages',
        where: { email: { equals: E2E_CONTACT_EMAIL } },
      })
      return
    } catch (error) {
      if (!isDatabaseBusy(error)) throw error
      await sleep(300 * attempt)
    }
  }
  console.warn(
    `Could not delete the e2e test messages from ${E2E_CONTACT_EMAIL} (database busy). ` +
      'Delete them in the admin under Customers → Messages.',
  )
}
