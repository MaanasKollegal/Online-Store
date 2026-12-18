/**
 * Reading and writing the bag cookie on the server.
 *
 * - `readCart()` works anywhere on the server (Server Components, actions).
 * - `writeCart()` only works in Server Actions and Route Handlers: Next.js
 *   can only set cookies on a response it hasn't started streaming yet.
 *
 * The cookie is httpOnly (page scripts can't read or change it; only the
 * server does) and SameSite=Lax (not sent on cross-site POSTs).
 */
import { cookies } from 'next/headers'

import { getCheckoutSettings, getPayloadClient } from '@/lib/queries'

import { CART_COOKIE, CART_COOKIE_MAX_AGE, parseCart, serializeCart, type CartLine } from './cart'
import { loadPricedCart } from './load'
import type { PricedCart } from './pricing'

export async function readCart(): Promise<CartLine[]> {
  const store = await cookies()
  return parseCart(store.get(CART_COOKIE)?.value)
}

export async function writeCart(lines: CartLine[]): Promise<void> {
  const store = await cookies()
  if (lines.length === 0) {
    store.delete(CART_COOKIE)
    return
  }
  store.set(CART_COOKIE, serializeCart(lines), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: CART_COOKIE_MAX_AGE,
  })
}

/** The current visitor's bag, priced from the database (bag page, checkout). */
export async function getPricedCart(): Promise<PricedCart> {
  const [lines, payload, settings] = await Promise.all([
    readCart(),
    getPayloadClient(),
    getCheckoutSettings(),
  ])
  return loadPricedCart(payload, lines, { maxQuantityPerItem: settings.maxQuantityPerItem ?? 10 })
}
