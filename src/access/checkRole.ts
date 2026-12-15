import type { User } from '@/payload-types'

/**
 * Roles a user can have. Stored on the `roles` field of the Users collection.
 *
 * - `admin`:    the store owner (and anyone they invite) — full access to the admin panel.
 * - `customer`: a shopper account. Not used until customer accounts are added;
 *               Phase 1 has guest-only browsing.
 */
export type Role = 'admin' | 'customer'

/**
 * True if `user` has at least one of `roles`.
 *
 * Every access-control function in this folder is built on this helper, so the
 * rules for "who counts as an admin" live in exactly one place.
 *
 * @example checkRole(['admin'], req.user) // => true for the store owner
 */
export const checkRole = (roles: Role[], user?: User | null): boolean => {
  if (!user?.roles) return false
  return roles.some((role) => user.roles?.includes(role))
}
