import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

/** The email address the e2e tests send Contact messages from. */
export const E2E_CONTACT_EMAIL = 'e2e-contact@example.com'

/**
 * Deletes the messages the e2e tests sent, so they don't pile up in the
 * admin's inbox (Customers → Messages) of your local store.
 */
export async function deleteE2EContactMessages(): Promise<void> {
  const payload = await getPayload({ config })
  await payload.delete({
    collection: 'contact-messages',
    where: { email: { equals: E2E_CONTACT_EMAIL } },
  })
}
