import { getTestPayload } from './payload'

/** A throwaway admin used only by the e2e tests (created and deleted by them). */
export const testUser = {
  email: 'e2e-admin@example.com',
  password: 'e2e-test-password',
  roles: ['admin'] as ('admin' | 'customer')[],
}

/**
 * Creates the e2e admin login (replacing any left over from an interrupted run).
 * Pass another user to give a spec file its own login.
 */
export async function seedTestUser(user: typeof testUser = testUser): Promise<void> {
  const payload = await getTestPayload()

  // Delete existing test user if any
  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: user.email,
      },
    },
  })

  // Create fresh test user
  await payload.create({
    collection: 'users',
    data: user,
  })
}

/** Deletes the e2e admin login after the tests. */
export async function cleanupTestUser(user: typeof testUser = testUser): Promise<void> {
  const payload = await getTestPayload()

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: user.email,
      },
    },
  })
}
