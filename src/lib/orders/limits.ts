/**
 * Checkout limits: how many orders one shopper, one network and the whole
 * store may place before the checkout says "not right now".
 *
 * WHY. Placing an order costs the attacker nothing but costs the shop a lot:
 *
 *   - every order takes its items out of stock straight away
 *     (src/lib/orders/placeOrder.ts). "Pay after ordering" orders keep them
 *     until the owner cancels by hand; card orders keep them until Stripe's
 *     payment page expires (60 minutes);
 *   - every "pay after ordering" order emails a confirmation, from the store's
 *     address, to whatever address was typed (src/lib/email).
 *
 * Without limits, a short script could mark every product "Sold out" and use
 * the store to send emails to strangers. These limits cap the damage. They
 * are NOT a substitute for the site-wide request limit in src/proxy.ts (60
 * POSTs a minute per IP), which stops floods of requests; these count ORDERS,
 * which that limit can't see.
 *
 * WHAT IS COUNTED (all checked in `checkOrderLimits()` before any stock is
 * taken; a double submit of an existing order is answered before this runs,
 * so it is never blocked):
 *
 *   limit                     counts                                 source
 *   ────────────────────────  ─────────────────────────────────────  ────────
 *   openUnpaidPerEmail   (3)  this email's orders that are unpaid    database
 *                             and not cancelled/refunded
 *   perEmailPerDay       (5)  this email's orders, any state, in     database
 *                             the last 24 hours
 *   perNetworkPerHour    (5)  orders placed from this IP address     memory
 *                             (IPv6: its /64) in the last hour
 *   storeUnpaidPerDay   (30)  ALL orders placed in the last 24 h     database
 *                             that are still unpaid and open: the
 *                             store-wide brake. null turns it off.
 *
 * A paid order never counts towards the "unpaid" limits, and cancelling the
 * fake orders in the admin frees the slots at once (the counts are live
 * database queries, not stored counters).
 *
 * EXEMPTIONS, and why they are safe:
 *
 *   - Reserved test addresses (name@example.com, *.test, ...; see
 *     isReservedTestAddress) skip the two per-email limits. The sample data,
 *     tests and e2e runs use them, such addresses never receive email, and an
 *     attacker can dodge per-email limits by inventing addresses anyway. They
 *     still count towards the per-network limit and the store-wide brake.
 *   - Loopback (127.0.0.1, ::1) and unknown addresses skip the per-network
 *     limit: that's your own computer during development, and "unknown"
 *     would put every such visitor in one shared bucket. In production the
 *     shop runs behind a proxy, so real visitors have real addresses (see
 *     TRUSTED_PROXY_COUNT in src/lib/security/clientIp.ts).
 *
 * TURNING THEM OFF. `CHECKOUT_LIMITS=off` in the environment disables every
 * limit. The integration tests set it (vitest.config.mts) because they place
 * many orders with one address; tests/int/checkout-security.int.spec.ts
 * passes explicit limits to switch them back on. Never set it in production.
 *
 * Changing a number: edit ORDER_LIMITS below; nothing else depends on the
 * values. docs/SECURITY-CHECKOUT.md explains each one for the owner.
 */
import type { Payload, Where } from 'payload'

import { isReservedTestAddress } from '@/lib/email/notifications'
import { STOCK_RELEASING_STATUSES } from '@/lib/orders/status'
import { getClientIp, rateLimitKey, UNKNOWN_IP } from '@/lib/security/clientIp'

export type OrderLimits = {
  /** Open (not cancelled/refunded) unpaid orders one email address may have at once. */
  openUnpaidPerEmail: number
  /** Orders one email address may place in 24 hours, whatever happened to them. */
  perEmailPerDay: number
  /** Orders one IP address (IPv6: one /64 network) may place in an hour. */
  perNetworkPerHour: number
  /**
   * Store-wide brake: once this many orders placed in the last 24 hours are
   * still unpaid and open, checkout pauses until some are paid or cancelled.
   * `null` turns the brake off.
   */
  storeUnpaidPerDay: number | null
}

/** The limits the live shop uses. See the table at the top of this file. */
export const ORDER_LIMITS: OrderLimits = {
  openUnpaidPerEmail: 3,
  perEmailPerDay: 5,
  perNetworkPerHour: 5,
  storeUnpaidPerDay: 30,
}

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Which limit was hit. Logged for the owner; the shopper sees `message`. */
export type LimitReason = 'email_open_unpaid' | 'email_per_day' | 'network_per_hour' | 'store_brake'

export type LimitBlock = { reason: LimitReason; message: string }

/** What the shopper sees. Friendly, and never says how the counting works. */
const MESSAGES: Record<LimitReason, string> = {
  email_open_unpaid:
    'You already have several orders with us that are waiting for payment. Please pay for or cancel one of those first, or contact us and we will help.',
  email_per_day:
    "You've placed several orders with this email address today. Please try again tomorrow, or contact us and we will help.",
  network_per_hour:
    'Too many orders have come from your network in the last hour. Please try again a little later, or contact us.',
  store_brake:
    "We're getting an unusual number of orders right now, so checkout is paused for a little while. Please try again later, or contact us.",
}

/** True when `CHECKOUT_LIMITS=off` (tests only, see the top of this file). */
export const limitsDisabled = (env: Record<string, string | undefined> = process.env): boolean =>
  env.CHECKOUT_LIMITS?.trim().toLowerCase() === 'off'

// -----------------------------------------------------------------------------
// The shopper's network (IP address)
// -----------------------------------------------------------------------------

/**
 * The current request's network key (IP, or IPv6 /64), or null outside a
 * request (tests, the seed script) and for addresses that are exempt.
 *
 * Reads the request headers through next/headers, which only works while
 * Next.js is handling a request; anywhere else it throws, which we treat as
 * "no network known". Loaded lazily so this module stays importable from
 * plain Node scripts.
 */
export async function currentNetwork(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers')
    return networkKey(getClientIp(await headers()))
  } catch {
    return null
  }
}

/** Loopback and unknown addresses aren't limited per network (see EXEMPTIONS above). */
export function networkKey(ip: string | null | undefined): string | null {
  if (!ip || ip === UNKNOWN_IP) return null
  if (ip === '::1' || /^127\./.test(ip)) return null
  return rateLimitKey(ip)
}

/**
 * When each network placed its recent orders (epoch ms), newest last.
 *
 * In memory on purpose: it needs no database column (so no IP addresses are
 * stored with orders) and the shop runs as a single server (SQLite). The
 * price is that a restart forgets it; the database-backed limits above still
 * hold. Bounded: old entries are dropped on every write, and if a flood of
 * distinct networks still fills it, the oldest networks are forgotten first.
 */
const recentByNetwork = new Map<string, number[]>()
const MAX_TRACKED_NETWORKS = 10_000

const recentOrders = (network: string, now: number): number[] =>
  (recentByNetwork.get(network) ?? []).filter((at) => now - at < HOUR_MS)

/** Remember that `network` just placed an order. Call only after the order is saved. */
export function recordOrderPlaced(network: string | null, now: number = Date.now()): void {
  if (!network) return
  const times = [...recentOrders(network, now), now]
  // Re-insert so the Map's insertion order is "least recently used first".
  recentByNetwork.delete(network)
  recentByNetwork.set(network, times)
  while (recentByNetwork.size > MAX_TRACKED_NETWORKS) {
    const oldest = recentByNetwork.keys().next().value
    if (oldest === undefined) break
    recentByNetwork.delete(oldest)
  }
}

/** Tests: forget every network. */
export function resetNetworkLimitsForTests(): void {
  recentByNetwork.clear()
}

// -----------------------------------------------------------------------------
// The check
// -----------------------------------------------------------------------------

/** Orders that still hold stock without being paid. */
const openUnpaid: Where = {
  and: [
    { paymentStatus: { equals: 'unpaid' } },
    { status: { not_in: [...STOCK_RELEASING_STATUSES] } },
  ],
}

const since = (ms: number, now: number): Where => ({
  createdAt: { greater_than: new Date(now - ms).toISOString() },
})

const countOrders = async (payload: Payload, where: Where): Promise<number> =>
  (await payload.count({ collection: 'orders', where })).totalDocs

export type LimitCheck = {
  /** The (already lower-cased) email from the checkout form. */
  email: string
  /** From currentNetwork(); null when unknown or exempt. */
  network: string | null
  limits?: OrderLimits
  now?: number
}

/**
 * Null when this order may go ahead, otherwise which limit it hits and the
 * message for the shopper. Cheap checks first; each database check is one
 * indexed COUNT query (customerEmail, paymentStatus and status are indexed).
 */
export async function checkOrderLimits(
  payload: Payload,
  { email, network, limits = ORDER_LIMITS, now = Date.now() }: LimitCheck,
): Promise<LimitBlock | null> {
  const block = (reason: LimitReason): LimitBlock => {
    // A warning in the server log, so the owner can see an attack happening.
    // The email is included (it's what the owner would search the admin for);
    // the IP is not, so the logs hold no addresses.
    payload.logger.warn(`Checkout limit "${reason}" refused an order for ${email}.`)
    return { reason, message: MESSAGES[reason] }
  }

  if (network && recentOrders(network, now).length >= limits.perNetworkPerHour) {
    return block('network_per_hour')
  }

  if (!isReservedTestAddress(email)) {
    const byEmail: Where = { customerEmail: { equals: email } }
    const [openForEmail, todayForEmail] = await Promise.all([
      countOrders(payload, { and: [byEmail, openUnpaid] }),
      countOrders(payload, { and: [byEmail, since(DAY_MS, now)] }),
    ])
    if (openForEmail >= limits.openUnpaidPerEmail) return block('email_open_unpaid')
    if (todayForEmail >= limits.perEmailPerDay) return block('email_per_day')
  }

  if (limits.storeUnpaidPerDay != null) {
    const openToday = await countOrders(payload, { and: [openUnpaid, since(DAY_MS, now)] })
    if (openToday >= limits.storeUnpaidPerDay) {
      payload.logger.error(
        `Checkout brake: ${openToday} unpaid orders were placed in the last 24 hours (limit ${limits.storeUnpaidPerDay}), so new orders are paused. Check Orders in the admin and cancel any fake ones to re-open checkout. See docs/SECURITY-CHECKOUT.md.`,
      )
      return block('store_brake')
    }
  }

  return null
}
