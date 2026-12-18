/**
 * A small in-memory rate limiter (sliding-window counter).
 *
 * Used by src/proxy.ts to cap how many requests one client (IP address, see
 * ./clientIp.ts) can make per minute, per kind of request (see
 * ./rateLimitRules.ts). It has no dependencies, so it runs anywhere Next.js
 * runs the proxy.
 *
 * ---------------------------------------------------------------------------
 * The algorithm: sliding-window counter
 * ---------------------------------------------------------------------------
 * Time is cut into fixed windows (e.g. one minute). For each client we keep
 * the count of the current window and of the previous one, and estimate the
 * number of requests in the last full window as
 *
 *     previous × (share of the previous window still inside the last minute)
 *   + current
 *
 * e.g. 20 s into a window, with 30 requests last window and 10 so far:
 * 30 × (40/60) + 10 = 30. This smooths out the "double burst at the window
 * edge" a plain fixed window allows, while storing only three numbers per
 * client (Cloudflare uses the same approximation).
 *
 * A request that would go over the limit is refused and NOT counted, so a
 * client that backs off is let back in as soon as its rate drops.
 *
 * ---------------------------------------------------------------------------
 * Limits of an in-memory limiter (read before scaling up)
 * ---------------------------------------------------------------------------
 * - Counts live in this Node.js process. That fits this store today (one
 *   server, SQLite). With several servers or serverless functions each one
 *   counts separately, so move the counts to Redis/Upstash or use the host's
 *   firewall rules instead. Restarting the server resets all counts.
 * - Memory is bounded: at most `maxKeys` clients are tracked (default 20,000,
 *   a few MB). When full, expired entries are dropped first, then the
 *   least-recently-seen ones, so a flood of fake addresses can't exhaust
 *   memory; at worst it makes the limiter forget some clients early.
 */

/** One limit: at most `limit` requests per `windowMs` for each client. */
export interface RateLimitRule {
  /** Short id, used in the counter key, logs and the RateLimit-Policy header. */
  name: string
  limit: number
  windowMs: number
}

export interface RateLimitResult {
  /** False when the request should be refused with 429 Too Many Requests. */
  allowed: boolean
  limit: number
  /** Requests left in the current sliding window (0 when refused). */
  remaining: number
  /** Seconds until a refused client may try again (0 when allowed). */
  retryAfterSeconds: number
}

interface Entry {
  /** Start of the current fixed window (ms since epoch, aligned to windowMs). */
  windowStart: number
  current: number
  previous: number
  /** After this time the entry carries no information and can be deleted. */
  expiresAt: number
}

export interface SlidingWindowLimiterOptions {
  /** Most clients tracked at once (all rules together). Default 20,000. */
  maxKeys?: number
  /** Clock, replaceable in tests. Default Date.now. */
  now?: () => number
}

export class SlidingWindowLimiter {
  private readonly entries = new Map<string, Entry>()
  private readonly maxKeys: number
  private readonly now: () => number
  private checksSinceSweep = 0

  constructor(options: SlidingWindowLimiterOptions = {}) {
    this.maxKeys = Math.max(1, options.maxKeys ?? 20_000)
    this.now = options.now ?? Date.now
  }

  /** How many clients are currently tracked (for tests and diagnostics). */
  get size(): number {
    return this.entries.size
  }

  /**
   * Counts one request by `key` against `rule` and says whether to allow it.
   * `key` should identify the client (see rateLimitKey in ./clientIp.ts).
   */
  check(rule: RateLimitRule, key: string, cost = 1): RateLimitResult {
    const now = this.now()
    const windowMs = rule.windowMs
    const windowStart = Math.floor(now / windowMs) * windowMs
    const mapKey = `${rule.name}|${key}`

    this.maybeSweep(now)

    let entry = this.entries.get(mapKey)
    if (entry) {
      // Re-insert so Map order stays "least recently seen first" for eviction.
      this.entries.delete(mapKey)
      if (entry.windowStart !== windowStart) {
        // Moved into a new window: the old "current" becomes "previous" if it
        // was the window just before, otherwise it is too old to matter.
        const wasPreviousWindow = entry.windowStart === windowStart - windowMs
        entry = {
          windowStart,
          current: 0,
          previous: wasPreviousWindow ? entry.current : 0,
          expiresAt: windowStart + 2 * windowMs,
        }
      }
    } else {
      this.makeRoom(now)
      entry = { windowStart, current: 0, previous: 0, expiresAt: windowStart + 2 * windowMs }
    }

    const elapsed = now - windowStart
    const previousWeight = 1 - elapsed / windowMs
    const estimated = entry.previous * previousWeight + entry.current

    if (estimated + cost > rule.limit) {
      this.entries.set(mapKey, entry)
      return {
        allowed: false,
        limit: rule.limit,
        remaining: 0,
        retryAfterSeconds: retryAfterSeconds(entry, rule, elapsed, cost),
      }
    }

    entry.current += cost
    this.entries.set(mapKey, entry)
    return {
      allowed: true,
      limit: rule.limit,
      remaining: Math.max(0, Math.floor(rule.limit - estimated - cost)),
      retryAfterSeconds: 0,
    }
  }

  /** Forgets every client (tests, or an admin "unblock everyone" in future). */
  reset(): void {
    this.entries.clear()
  }

  /** Drops expired entries now and then, so idle clients don't pile up. */
  private maybeSweep(now: number): void {
    this.checksSinceSweep += 1
    if (this.checksSinceSweep < 1_000) return
    this.checksSinceSweep = 0
    this.sweepExpired(now)
  }

  private sweepExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key)
    }
  }

  /** Before adding a client: if full, drop expired entries, then the oldest 10%. */
  private makeRoom(now: number): void {
    if (this.entries.size < this.maxKeys) return
    this.sweepExpired(now)
    if (this.entries.size < this.maxKeys) return
    let toEvict = Math.max(1, Math.ceil(this.maxKeys / 10))
    for (const key of this.entries.keys()) {
      this.entries.delete(key)
      toEvict -= 1
      if (toEvict === 0) break
    }
  }
}

/**
 * Seconds until `cost` more requests fit under the limit, assuming the client
 * sends nothing meanwhile. Always at least 1.
 */
function retryAfterSeconds(
  entry: Entry,
  rule: RateLimitRule,
  elapsed: number,
  cost: number,
): number {
  const { windowMs, limit } = rule
  let waitMs: number

  if (entry.current + cost <= limit && entry.previous > 0) {
    // Fits once enough of the previous window has slid out:
    //   previous × (1 - t/window) + current + cost ≤ limit
    const t = windowMs * (1 - (limit - entry.current - cost) / entry.previous)
    waitMs = t - elapsed
  } else {
    // Must wait for the next window, where today's count becomes "previous":
    //   current × (1 - t/window) + cost ≤ limit
    const untilNextWindow = windowMs - elapsed
    const t = entry.current > 0 ? windowMs * (1 - (limit - cost) / entry.current) : 0
    waitMs = untilNextWindow + Math.max(0, t)
  }

  return Math.max(1, Math.ceil(waitMs / 1000))
}
