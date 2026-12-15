import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

/** A throwaway admin used only by the e2e tests (created and deleted by them). */
export const testUser = {
  email: 'e2e-admin@example.com',
  password: 'e2e-test-password',
  roles: ['admin'] as ('admin' | 'customer')[],
}

/**
 * Creates the e2e admin login (replacing any left over from an interrupted run).
 */
export async function seedTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  // Delete existing test user if any
  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })

  // Create fresh test user
  await payload.create({
    collection: 'users',
    data: testUser,
  })
}

/** Deletes the e2e admin login after the tests. */
export async function cleanupTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })
}
