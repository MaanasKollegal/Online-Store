/**
 * Access-control functions.
 *
 * Payload calls these before every read/create/update/delete, both from the
 * admin panel and from the REST/GraphQL APIs. Each one returns:
 *   - `true`   → allowed
 *   - `false`  → denied
 *   - a `Where` query → allowed, but only for documents matching the query
 *                       (e.g. "only published products").
 *
 * Note: Payload's Local API (`payload.find(...)` in our own server code) skips
 * access control by default (`overrideAccess: true`). That is why the
 * storefront's query helpers in `src/lib/queries.ts` filter for published,
 * visible content explicitly.
 *
 * Docs: https://payloadcms.com/docs/access-control/overview
 */
import type { Access, FieldAccess } from 'payload'

import { checkRole } from './checkRole'

/** Anyone, including logged-out shoppers. */
export const publicAccess: Access = () => true

/** Only users with the `admin` role. */
export const isAdmin: Access = ({ req }) => checkRole(['admin'], req.user)

/** Field-level version of `isAdmin` (e.g. only admins may change a user's roles). */
export const adminOnlyFieldAccess: FieldAccess = ({ req }) => checkRole(['admin'], req.user)

/** Admins see everything; everyone else only sees published documents. */
export const adminOrPublishedStatus: Access = ({ req }) => {
  if (checkRole(['admin'], req.user)) return true
  return { _status: { equals: 'published' } }
}

/** Admins see everything; a logged-in user sees only their own user record. */
export const adminOrSelf: Access = ({ req }) => {
  if (checkRole(['admin'], req.user)) return true
  if (req.user) return { id: { equals: req.user.id } }
  return false
}

/**
 * Admins see everything; a logged-in customer sees only documents whose
 * `customer` field is them (their carts, orders, addresses). Required by the
 * ecommerce plugin; used from Phase 2 onwards.
 */
export const isDocumentOwner: Access = ({ req }) => {
  if (checkRole(['admin'], req.user)) return true
  if (req.user?.id) return { customer: { equals: req.user.id } }
  return false
}
