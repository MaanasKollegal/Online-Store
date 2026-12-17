/**
 * A small in-memory rate limiter: "at most `limit` actions per `windowMs` per
 * key" (the key is usually the visitor's IP address).
 *
 * Used by the Contact form (src/lib/contactMessages.ts) so one person or bot
 * can't flood the admin's inbox. Generic, so later features (e.g. login or
 * order-lookup attempts) can reuse it.
 *
 * ## How it counts: a sliding window
 *
 * For each key it remembers the time of each accepted action in the last
 * window. A new action is allowed while fewer than `limit` of those are
 * younger than `windowMs`. So with 5 per 10 minutes, the 6th message is
 * refused until the 1st one is 10 minutes old; there is no "reset at the top
 * of the hour" moment that lets someone send 5 at 10:59 and 5 more at 11:00
 * (the weakness of a simpler fixed-window counter).
 *
 * Memory stays small: at most `limit` timestamps per key, expired timestamps
 * are dropped whenever a key is used, keys with nothing left are deleted, a
 * full sweep runs at most once per window, and `maxKeys` caps the total (the
 * least recently active keys are dropped first if it's ever reached).
 *
 * ## Limits of an in-memory limiter (read before deploying)
 *
 * The counts live in this server process's memory. That is fine for this
 * store's setup (one Node process serving everything), but:
 *   - Restarting or redeploying the server clears the counts.
 *   - If the site ever runs as several instances (several containers, or
 *     serverless functions such as Vercel's), each instance counts on its own,
 *     so the real limit becomes `limit × instances`, and serverless instances
 *     may be thrown away between requests. A multi-instance host needs a
 *     shared store instead (e.g. Redis/Upstash, or a database table).
 *
 * ## The clock is injectable
 *
 * Every method takes an optional `now` (milliseconds since 1970), and the
 * constructor takes a `clock` function used when `now` is left out. Tests use
 * that to jump 10 minutes ahead instantly instead of waiting.
 */

export type RateLimitDecision = {
  /** Whether the action may go ahead. */
  allowed: boolean
  /** How many more actions this key may make in the current window (after this one, for `consume`). */
  remaining: number
  /** When refused: milliseconds until the oldest counted action expires and a slot frees up. 0 when allowed. */
  retryAfterMs: number
}

export type RateLimiterOptions = {
  /** Most actions allowed per key within one window, e.g. 5. */
  limit: number
  /** Window length in milliseconds, e.g. 10 * 60 * 1000 for 10 minutes. */
  windowMs: number
  /** Where "now" comes from when a method isn't given one. Defaults to `Date.now`. */
  clock?: () => number
  /**
   * Most keys remembered at once (default 10,000). A safety net against
   * memory growth if a flood of requests arrives with a different key each
   * time (e.g. forged IP headers). Least recently active keys go first.
   */
  maxKeys?: number
}

export class SlidingWindowRateLimiter {
  readonly limit: number
  readonly windowMs: number
  private readonly clock: () => number
  private readonly maxKeys: number

  /**
   * key → times (ms) of the accepted actions still inside the window, oldest
   * first. A Map keeps insertion order, which `consume` uses to track "least
   * recently active" for the `maxKeys` cap.
   */
  private readonly hits = new Map<string, number[]>()
  private lastSweepAt = Number.NEGATIVE_INFINITY

  constructor({ limit, windowMs, clock = Date.now, maxKeys = 10_000 }: RateLimiterOptions) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a whole number ≥ 1')
    if (!(windowMs > 0)) throw new Error('windowMs must be greater than 0')
    this.limit = limit
    this.windowMs = windowMs
    this.clock = clock
    this.maxKeys = maxKeys
  }

  /** Would an action by `key` be allowed right now? Records nothing. */
  check(key: string, now: number = this.clock()): RateLimitDecision {
    this.sweepIfDue(now)
    return this.decide(this.activeHits(key, now), now)
  }

  /**
   * Try to perform an action: if allowed, it is counted immediately.
   *
   * Checking and recording happen together, with no `await` in between, so
   * two requests arriving at the same moment can't both squeeze through the
   * last free slot. If the action then fails (e.g. the database save throws),
   * call `refund` so it doesn't count.
   */
  consume(key: string, now: number = this.clock()): RateLimitDecision {
    this.sweepIfDue(now)
    const active = this.activeHits(key, now)
    const decision = this.decide(active, now)
    if (!decision.allowed) return decision

    active.push(now)
    // Delete + set moves the key to the end of the Map: "most recently active".
    this.hits.delete(key)
    this.hits.set(key, active)
    this.enforceMaxKeys()
    return { ...decision, remaining: decision.remaining - 1 }
  }

  /**
   * Take back one action counted by `consume` at time `at` (pass the same
   * `now` you gave `consume`). Used when the action didn't happen after all,
   * so only successful actions count against the limit.
   */
  refund(key: string, at: number): void {
    const list = this.hits.get(key)
    if (!list) return
    const index = list.lastIndexOf(at)
    if (index === -1) return
    list.splice(index, 1)
    if (list.length === 0) this.hits.delete(key)
  }

  /** Forget one key's history, or everyone's when called without a key. */
  reset(key?: string): void {
    if (key === undefined) this.hits.clear()
    else this.hits.delete(key)
  }

  /** Number of keys currently remembered (for tests and monitoring). */
  get size(): number {
    return this.hits.size
  }

  /** Drop expired timestamps for every key, and keys left with none. */
  prune(now: number = this.clock()): void {
    for (const key of [...this.hits.keys()]) this.activeHits(key, now)
    this.lastSweepAt = now
  }

  // ---------------------------------------------------------------------------

  /**
   * The key's timestamps still inside the window. Expired ones are removed
   * from memory on the way (and the key itself if nothing is left), so every
   * use of a key cleans up after it.
   *
   * "Inside the window" means younger than `windowMs`: an action at exactly
   * `now - windowMs` has just expired.
   */
  private activeHits(key: string, now: number): number[] {
    const list = this.hits.get(key)
    if (!list) return []
    const cutoff = now - this.windowMs
    const active = list.filter((time) => time > cutoff)
    if (active.length === 0) this.hits.delete(key)
    else if (active.length !== list.length) this.hits.set(key, active)
    return active
  }

  private decide(active: number[], now: number): RateLimitDecision {
    if (active.length < this.limit) {
      return { allowed: true, remaining: this.limit - active.length, retryAfterMs: 0 }
    }
    // A slot frees up when the oldest counted action leaves the window. With
    // more than `limit` entries (impossible via consume, but cheap to handle),
    // the one that matters is the one that brings the count below the limit.
    const freesSlot = active[active.length - this.limit]
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, freesSlot + this.windowMs - now),
    }
  }

  /**
   * Keys of visitors who never come back would otherwise stay in memory
   * forever (their timestamps are only cleaned when that key is used). A full
   * pass over all keys at most once per window keeps that bounded and cheap.
   */
  private sweepIfDue(now: number): void {
    if (now - this.lastSweepAt >= this.windowMs) this.prune(now)
  }

  private enforceMaxKeys(): void {
    if (this.hits.size <= this.maxKeys) return
    // Map iteration starts with the least recently active key (see consume).
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break
      this.hits.delete(key)
    }
  }
}
