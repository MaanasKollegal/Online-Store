/**
 * Secret order links.
 *
 * Guests have no account, so the order confirmation page is protected by a
 * random token in its URL: /orders/<token>. Anyone with the link can see the
 * order (like a shared Google Doc link), nobody can guess it: 32 random bytes
 * is 256 bits, more than a bank card number and its PIN by a huge margin.
 *
 * Server only (uses node:crypto).
 */
import { randomBytes } from 'node:crypto'

/** 43 URL-safe characters, e.g. "q2X0d...". */
export const generateAccessToken = (): string => randomBytes(32).toString('base64url')

/** Shape check before touching the database, so junk URLs 404 without a query. */
export const looksLikeAccessToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
