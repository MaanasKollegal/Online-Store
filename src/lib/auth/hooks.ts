/**
 * Hooks that guard admin accounts. Attached to the Users collection in
 * src/collections/Users.ts.
 *
 * Both are `beforeOperation` hooks: Payload runs them at the very start of
 * an operation, before access checks, validation or password hashing. That
 * is the one place that sees EVERY way a password gets set:
 *
 *   operation        triggered by
 *   ---------------  ------------------------------------------------------
 *   create           "Create first user" (POST /api/users/first-register),
 *                    an admin adding a user (POST /api/users)
 *   update           changing a password in the admin, or PATCH /api/users/:id
 *   resetPassword    the link in a "forgot password" email
 *                    (POST /api/users/reset-password)
 *
 * (Field validation can't do this job: Payload sets passwords outside the
 * normal field pipeline, and its own check only asks for 3 characters.)
 *
 * ## Why server code (the Local API) is skipped
 *
 * Requests from browsers and API clients arrive with `req.payloadAPI` set to
 * "REST" (or "GraphQL", which this store switches off). Our own server code
 * calls `payload.create(...)` directly, which Payload marks "local". The
 * integration tests create throwaway users with short passwords that way,
 * and so does code on other open branches, so the rules apply to every
 * request from outside and the seed script checks its password itself
 * (src/seed/index.ts). Anything that reaches the store over HTTP, including
 * the admin panel, goes through these checks.
 */
import {
  APIError,
  ValidationError,
  type CollectionBeforeOperationHook,
  type PayloadRequest,
  type Where,
} from 'payload'

import { checkPassword, type PasswordOwner } from './passwordPolicy'
import { firstAdminSignupAllowed } from './serverSettings'

/** True for requests that came from outside the server (browser, admin panel, API client). */
const isExternalRequest = (req: PayloadRequest) => req.payloadAPI !== 'local'

/**
 * Whose password is being set, so checkPassword can refuse one that contains
 * their own email or name. Looked up from the database for updates and
 * resets, because those requests usually send only the new password.
 */
async function findOwner(
  operation: string,
  args: { data?: Record<string, unknown>; id?: number | string },
  req: PayloadRequest,
): Promise<PasswordOwner> {
  const data = args.data ?? {}
  const owner: PasswordOwner = {
    email: typeof data.email === 'string' ? data.email : undefined,
    name: typeof data.name === 'string' ? data.name : undefined,
  }

  // `payload.db` reads straight from the database: no hooks, no access
  // checks, and it can match on hidden fields such as resetPasswordToken.
  let where: Where | undefined
  if (operation === 'update' && args.id !== undefined) where = { id: { equals: args.id } }
  if (operation === 'resetPassword' && typeof data.token === 'string') {
    where = { resetPasswordToken: { equals: data.token } }
  }
  if (!where) return owner

  const existing = (await req.payload.db.findOne({ collection: 'users', where, req })) as {
    email?: string
    name?: string | null
  } | null
  return {
    email: owner.email ?? existing?.email,
    name: owner.name ?? existing?.name,
  }
}

/**
 * Refuse weak passwords (rules in src/lib/auth/passwordPolicy.ts).
 *
 * Throws Payload's ValidationError with `path: 'password'` and the reason as
 * its message. The REST API answers 400 with the reason in
 * `errors[0].message`, which the admin shows in its error toast.
 */
export const enforcePasswordPolicy: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (!['create', 'update', 'resetPassword'].includes(operation)) return args
  if (!isExternalRequest(req)) return args

  const password = (args as { data?: { password?: unknown } }).data?.password
  // No password in this request (e.g. only a name change): nothing to check.
  if (password === undefined) return args

  const owner = await findOwner(operation, args as never, req)
  const problem = checkPassword(password, owner)
  if (problem) {
    const error = new ValidationError(
      { collection: 'users', errors: [{ path: 'password', message: problem }] },
      req.t,
    )
    // Also put the reason in the top-level message (instead of Payload's
    // generic "The following field is invalid: password"). In a production
    // build Payload's REST error formatter can receive this error from a
    // separately bundled copy of the `payload` package, fail its
    // `instanceof ValidationError` check and send only `message`, dropping
    // the per-field details. With the reason in `message`, the admin's error
    // toast always says what's wrong. Seen with `next build && next start`.
    error.message = problem
    throw error
  }
  return args
}

/**
 * Close the public "Create first user" screen on production servers unless
 * ALLOW_FIRST_ADMIN_SIGNUP=true (reasons in firstAdminSignupAllowed,
 * src/lib/auth/serverSettings.ts).
 *
 * How it recognises that screen: it's the only way a request from outside
 * can create a user without being logged in, and only while there are no
 * users yet. (Payload's first-register endpoint skips the collection's
 * `create: isAdmin` rule, which is exactly why it needs its own guard.) A
 * logged-in admin adding a user is untouched, and an anonymous
 * `POST /api/users` on a store that has users still gets the ordinary
 * "not allowed" answer from the access rules.
 */
export const guardFirstAdminSignup: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (operation !== 'create' || !isExternalRequest(req) || req.user) return args
  if (firstAdminSignupAllowed()) return args
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  if (totalDocs > 0) return args

  throw new APIError(
    'Creating the first admin from the website is turned off on a live server, so a stranger can\'t claim the store before you do. Create your login with "npm run seed" (set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env), or set ALLOW_FIRST_ADMIN_SIGNUP=true, restart, sign up, then remove it. See docs/SECURITY-ADMIN.md.',
    403,
    null,
    true,
  )
}
