import type { CollectionConfig, FieldHook } from 'payload'

import { adminOnlyFieldAccess, adminOrSelf, isAdmin } from '@/access'
import { checkRole, type Role } from '@/access/checkRole'
import { enforcePasswordPolicy, guardFirstAdminSignup } from '@/lib/auth/hooks'
import { PASSWORD_RULES_SUMMARY } from '@/lib/auth/passwordPolicy'
import { passwordResetEmailHTML, sessionCookieSecure } from '@/lib/auth/serverSettings'

/**
 * The very first account created on a fresh database becomes an admin.
 *
 * Payload shows a "Create your first user" screen at /admin on an empty
 * database. Without this hook that user would get the default `customer`
 * role and be locked out of the admin panel.
 */
const ensureFirstUserIsAdmin: FieldHook = async ({ operation, req, value }) => {
  if (operation !== 'create') return value

  const { totalDocs } = await req.payload.count({ collection: 'users' })
  const roles: Role[] = Array.isArray(value) ? value : []
  if (totalDocs === 0 && !roles.includes('admin')) return [...roles, 'admin']
  return value
}

/**
 * Users: people who can log in.
 *
 * Phase 1 only needs admin accounts (the store owner). The `customer` role is
 * defined now because the ecommerce plugin uses this same collection for
 * shopper accounts and order history in later phases.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    useAsTitle: 'email',
    defaultColumns: ['email', 'name', 'roles'],
    group: 'Settings',
    description: `Admin logins. Passwords: ${PASSWORD_RULES_SUMMARY}`,
  },
  /**
   * Login security. Every value is spelled out, even where it matches
   * Payload's default, so the rules are visible and reviewable in one place.
   * Background and how to change them: docs/SECURITY-ADMIN.md.
   */
  auth: {
    /**
     * Idle timeout: a login token lasts 2 hours (in seconds). While you use
     * the admin it renews itself in the background, and shortly before it
     * runs out an idle tab asks "Stay logged in?". So in practice you're
     * signed out after about 2 hours of NOT using the admin, which limits
     * the damage if a laptop is left open or a cookie is stolen. (Was 14
     * days.)
     */
    tokenExpiration: 60 * 60 * 2,

    /**
     * Sessions: each login is recorded on the user, and a token only works
     * while its session exists. Logging out ends the session for real
     * (not just in this browser), and changing your password ends every
     * other session. Payload's default, kept on purpose.
     */
    useSessions: true,

    /**
     * Brute-force protection, per account: after 5 wrong passwords in a row
     * the account is locked for 15 minutes, even if the next guess is right.
     * A successful login resets the count. On top of this, src/proxy.ts
     * (from the site-wide security PR) limits login attempts per IP address.
     *
     * Trade-off: someone who knows your email can lock you out for 15
     * minutes at a time by typing wrong passwords. That is an annoyance,
     * not a break-in, and the per-IP limit slows it down. Another admin can
     * unlock you sooner (Users → your account → Force Unlock).
     */
    maxLoginAttempts: 5,
    lockTime: 15 * 60 * 1000, // milliseconds

    /**
     * The login cookie (`payload-token`):
     *   - httpOnly (always, set by Payload): page scripts can't read it, so
     *     a script injected into a page couldn't steal it.
     *   - secure: sent over https only, whenever NEXT_PUBLIC_SERVER_URL is
     *     https. Off on http://localhost, where it would block logging in.
     *   - sameSite 'Lax': not sent with requests other websites trigger in
     *     the background (forms, fetch), which blocks most cross-site request
     *     forgery. 'Strict' would also drop it when you follow a link to the
     *     admin from an email (e.g. a new-order alert), forcing a fresh login
     *     every time, so Lax is the usual balance. payload.config.ts adds an
     *     origin allowlist (`csrf`) as a second layer.
     */
    cookies: {
      secure: sessionCookieSecure(),
      sameSite: 'Lax',
    },

    forgotPassword: {
      // Reset links work for 1 hour, once.
      expiration: 60 * 60 * 1000,
      // At most one reset email per account per 10 minutes (Payload's
      // default is 15 seconds), so nobody can flood your inbox with them.
      minRequestInterval: 10 * 60 * 1000,
      // Our own email body, with a link built from NEXT_PUBLIC_SERVER_URL
      // rather than the request's Host header (see passwordResetURL).
      generateEmailHTML: ({ token } = {}) => passwordResetEmailHTML(token ?? ''),
      generateEmailSubject: () => 'Reset your store admin password',
    },
  },
  hooks: {
    // Order matters: refuse a closed first-signup screen before complaining
    // about the password typed into it.
    beforeOperation: [guardFirstAdminSignup, enforcePasswordPolicy],
  },
  access: {
    // Who may open the admin panel at /admin at all.
    admin: ({ req }) => checkRole(['admin'], req.user),
    create: isAdmin,
    read: adminOrSelf,
    update: adminOrSelf,
    delete: isAdmin,
    unlock: isAdmin,
  },
  fields: [
    // `email` and `password` are added automatically by `auth: true`.
    {
      name: 'name',
      type: 'text',
    },
    {
      name: 'roles',
      type: 'select',
      hasMany: true,
      defaultValue: ['customer'],
      required: true,
      options: [
        { label: 'Admin', value: 'admin' },
        { label: 'Customer', value: 'customer' },
      ],
      // Only admins can see or change roles, so nobody can promote themselves.
      access: {
        create: adminOnlyFieldAccess,
        read: adminOnlyFieldAccess,
        update: adminOnlyFieldAccess,
      },
      hooks: {
        beforeChange: [ensureFirstUserIsAdmin],
      },
      admin: {
        description: 'Admins can use this admin panel. Customers can only shop.',
      },
    },
  ],
}
