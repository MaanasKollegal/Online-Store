/**
 * Server side of the Contact form: validate, check the spam traps, apply the
 * rate limit, and save the message for the admin to read.
 *
 * SERVER ONLY. This file talks to the database (it imports the Payload
 * config), so it must never be imported by a Client Component. The browser
 * reaches it only through the server action in
 * src/app/(frontend)/contact/actions.ts.
 *
 * Why the logic lives here and not in the action: Next.js's `headers()` only
 * works while handling a real request, so code that calls it can't run in a
 * plain test. The action does the request-specific part (finding the
 * visitor's IP address) and passes everything else in, which lets
 * tests/int/contact.int.spec.ts exercise all of this against a test database,
 * with a fake clock and its own rate limiter.
 *
 * Why save with the Local API: the `contact-messages` collection's `create`
 * access is `() => false`, which closes `POST /api/contact-messages` and the
 * admin's "Create new" to everyone, so bots can't skip this file's checks by
 * posting to the REST API. The Local API skips access control by default
 * (`overrideAccess: true`), so this file is the one way in.
 */
import { randomUUID } from 'node:crypto'

import {
  CONTACT_SPAM_TRAPS,
  parseContactForm,
  readFormField,
  toContactFormValues,
  type ContactFormSource,
  type ContactSubmitResult,
} from './contact'
import { getPayloadClient } from './queries'
import { SlidingWindowRateLimiter } from './rateLimit'

// -----------------------------------------------------------------------------
// Rate limit
// -----------------------------------------------------------------------------

/**
 * At most 5 saved messages per IP address per 10 minutes. Generous for a
 * person (even one who sends a message, then remembers two more things), but
 * stops a script from filling the inbox with hundreds.
 *
 * Only messages that are actually SAVED count: validation errors and
 * submissions dropped by the spam traps don't, so a shopper who gets their
 * email wrong three times isn't locked out.
 */
export const CONTACT_RATE_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 } as const

/** A fresh limiter with the Contact form's settings. Tests create one each, so they don't affect each other. */
export const createContactRateLimiter = () => new SlidingWindowRateLimiter(CONTACT_RATE_LIMIT)

/**
 * The limiter the live site uses: one per server process, shared by every
 * request (see the notes on in-memory limits in src/lib/rateLimit.ts).
 *
 * Tests never touch it: they pass their own limiter to submitContactMessage,
 * so there is no "reset for tests" switch that could weaken it in production.
 */
const contactRateLimiter = createContactRateLimiter()

// -----------------------------------------------------------------------------
// Client IP address
// -----------------------------------------------------------------------------

/** Longest IP "address" we keep; a real one is at most 45 characters (IPv6). */
const MAX_IP_LENGTH = 64

/**
 * The visitor's IP address, from the request headers, for the rate limit.
 *
 *   1. `X-Forwarded-For`: "client, proxy1, proxy2". The first entry is the
 *      original visitor. Next.js sets it to the connecting address when the
 *      request doesn't already have one, so it is present on `next dev` and
 *      `next start`.
 *   2. `X-Real-IP`: set by some proxies (e.g. Nginx setups) instead.
 *   3. `'unknown'`: neither header. Everyone without one then shares a single
 *      rate-limit bucket. That's the safe direction (it can only make the limit
 *      stricter), and it doesn't happen with Next.js's own server.
 *
 * TRUST: these headers come from the client unless a proxy in front of the
 * app overwrites them. Behind a proxy or host that sets them (Nginx, Caddy,
 * Vercel, Cloudflare...), they're reliable. If the Node server is exposed to
 * the internet directly, a bot can send a made-up X-Forwarded-For on every
 * request and dodge the per-IP limit. The spam traps still apply, and the
 * limiter's `maxKeys` cap keeps memory bounded. Note too that IPv6 users can
 * often switch between many addresses, so per-IP limits are a brake, not a wall.
 *
 * Values are trimmed, lower-cased (IPv6 hex is case-insensitive) and capped
 * in length, so a forged multi-kilobyte header can't become a huge map key.
 */
export function clientIpFromHeaders(headers: Pick<Headers, 'get'>): string {
  const forwardedFor = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const realIp = headers.get('x-real-ip')?.trim()
  const ip = forwardedFor || realIp
  return ip ? ip.slice(0, MAX_IP_LENGTH).toLowerCase() : 'unknown'
}

// -----------------------------------------------------------------------------
// Spam traps
// -----------------------------------------------------------------------------

/** Which spam trap a submission fell into, or `null` if it looks human. */
export type SpamTrapReason = 'honeypot' | 'missing-timestamp' | 'too-fast' | 'too-old'

/**
 * Check the two hidden spam-trap fields (see CONTACT_SPAM_TRAPS in
 * src/lib/contact.ts for what they are and why).
 *
 *   - honeypot: the hidden `website` field must be empty.
 *   - timestamp: `startedAt` must be a plain number of milliseconds, at least
 *     `minFillMs` (3 s) old and at most `maxAgeMs` (3 days) old. A timestamp
 *     in the future gives a negative age, so it counts as "too fast"; only a
 *     forged form can produce one, because the server wrote the value itself.
 *
 * `now` is passed in (not read from the clock) so tests can control time.
 */
export function checkSpamTraps(source: ContactFormSource, now: number): SpamTrapReason | null {
  if (readFormField(source, CONTACT_SPAM_TRAPS.honeypotField).trim() !== '') return 'honeypot'

  // Digits only: rejects "", "abc", "1e12", "-5" and decimals, which `Number()`
  // alone would happily turn into numbers. 15 digits covers any real date.
  const raw = readFormField(source, CONTACT_SPAM_TRAPS.startedAtField).trim()
  if (!/^\d{1,15}$/.test(raw)) return 'missing-timestamp'

  const age = now - Number(raw)
  if (age < CONTACT_SPAM_TRAPS.minFillMs) return 'too-fast'
  if (age > CONTACT_SPAM_TRAPS.maxAgeMs) return 'too-old'
  return null
}

// -----------------------------------------------------------------------------
// Submitting a message
// -----------------------------------------------------------------------------

export type SubmitContactOptions = {
  /** The visitor's IP address (see clientIpFromHeaders), the rate-limit key. */
  ip: string
  /** The current time in ms. Passed in so tests can control it. Default: `Date.now()`. */
  now?: number
  /** Which rate limiter to use. Default: the site-wide one. Tests pass their own. */
  limiter?: SlidingWindowRateLimiter
}

/** The longest `startedAt` echoed back to the form; a real one has 13 digits. */
const MAX_STARTED_AT_LENGTH = 20

/**
 * Handle one Contact form submission, from the raw form data to a result the
 * form can render (see ContactSubmitResult in src/lib/contact.ts).
 *
 * In order:
 *   1. Validate. Problems go back to the shopper, field by field, with what
 *      they typed so nothing is lost. Validation comes BEFORE the spam traps:
 *      someone who presses Send on an empty form a second after the page
 *      loads should see "please tell us your name", not a fake "thanks".
 *   2. Spam traps. If one trips, report SUCCESS but save nothing (see below).
 *   3. Rate limit: 5 saved messages per IP per 10 minutes.
 *   4. Save with status "new", so it shows up in the admin under Messages.
 *
 * Never throws: a failure becomes `{ status: 'error' }`, and the details go
 * to the server log WITHOUT the shopper's message or email address. Server
 * logs are often kept for a long time and shared with hosting tools, so
 * personal data doesn't belong there.
 */
export async function submitContactMessage(
  source: ContactFormSource,
  { ip, now = Date.now(), limiter = contactRateLimiter }: SubmitContactOptions,
): Promise<ContactSubmitResult> {
  // A new id per submission. The form uses it as a React key to re-create its
  // fields with the returned values (see ContactForm.tsx).
  const submissionId = randomUUID()
  // Echoed back on failures so the spam-trap clock keeps counting from when
  // the page was first shown (capped: it's sent back in the response).
  const startedAt = readFormField(source, CONTACT_SPAM_TRAPS.startedAtField)
    .trim()
    .slice(0, MAX_STARTED_AT_LENGTH)

  // 1. Validate
  const parsed = parseContactForm(source)
  if (!parsed.ok) {
    return {
      status: 'invalid',
      submissionId,
      errors: parsed.errors,
      values: parsed.values,
      startedAt,
    }
  }
  const { data } = parsed
  const values = toContactFormValues(data)

  // What a successful submission looks like to the sender. Built once so the
  // real save and the spam-trap "save" return exactly the same thing.
  const success: ContactSubmitResult = {
    status: 'success',
    submissionId,
    name: data.name,
    email: data.email,
    // If the shopper sends another message, its spam-trap clock starts now.
    nextStartedAt: now,
  }

  // 2. Spam traps.
  //
  // A tripped trap gets the SAME success response as a real message, and
  // nothing is saved. If bots were told "rejected: you filled in the hidden
  // field" or "too fast", their authors would simply adjust the bot until it
  // got through. A bot that always sees "Thanks!" learns nothing, and moves on
  // believing it succeeded. (The cost: a real person caught by a trap would
  // also see "Thanks!". The traps are tuned so that can't reasonably happen;
  // see CONTACT_SPAM_TRAPS.)
  const trap = checkSpamTraps(source, now)
  if (trap) {
    await logInfo(`Contact form: discarded a likely spam submission (trap: ${trap}).`)
    return success
  }

  // 3. Rate limit. `consume` counts this message right away (so two requests
  // racing for the last slot can't both get it); it's refunded below if the
  // save fails, so only saved messages count.
  const decision = limiter.consume(ip, now)
  if (!decision.allowed) {
    await logInfo('Contact form: refused a message from one address (rate limit reached).')
    const minutes = Math.max(1, Math.ceil(decision.retryAfterMs / 60_000))
    return {
      status: 'rate-limited',
      submissionId,
      message: `You’ve sent us several messages in the last few minutes, so we’ve paused new ones for a moment. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}. We’ve received the earlier ones.`,
      retryAfterSeconds: Math.ceil(decision.retryAfterMs / 1000),
      values,
      startedAt,
    }
  }

  // 4. Save
  try {
    const payload = await getPayloadClient()
    await payload.create({
      collection: 'contact-messages',
      data: { ...data, status: 'new' },
      // The collection's `create` access is `() => false` for the API and
      // admin. The Local API skips access control by default; spelled out
      // here because this line is the reason that rule is safe.
      overrideAccess: true,
      depth: 0,
    })
    return success
  } catch (error) {
    limiter.refund(ip, now)
    await logSaveFailure(error)
    return {
      status: 'error',
      submissionId,
      message:
        'Sorry, something went wrong on our side and your message wasn’t sent. Please try again in a moment.',
      values,
      startedAt,
    }
  }
}

// -----------------------------------------------------------------------------
// Logging, without personal data
// -----------------------------------------------------------------------------

/** Log through Payload's logger (pino, the same output as the rest of the server). */
async function logInfo(message: string): Promise<void> {
  try {
    const payload = await getPayloadClient()
    payload.logger.info(message)
  } catch {
    console.info(message)
  }
}

/**
 * Log why a save failed, with enough detail to fix it but no personal data.
 *
 * Why not just log the error object: database errors from Drizzle (which
 * Payload uses under the hood) include the failed SQL statement and its
 * PARAMETERS in their message, i.e. the shopper's name, email and the whole
 * message. So this logs the error's type, codes, the names of any fields
 * Payload rejected, and the stack trace minus its first line (which repeats
 * the message). That's enough to tell "database locked" from "validation
 * failed" from a bug, and to find the line that threw.
 */
async function logSaveFailure(error: unknown): Promise<void> {
  const err = error instanceof Error ? error : new Error(String(error))
  const details = {
    errorName: err.name,
    code: (err as { code?: unknown }).code,
    causeCode: (err.cause as { code?: unknown } | undefined)?.code,
    // Payload's ValidationError lists the problem fields under data.errors[].path.
    invalidFields: (err as { data?: { errors?: { path?: string }[] } }).data?.errors?.map(
      (entry) => entry.path,
    ),
    stack: err.stack?.split('\n').slice(1).join('\n'),
  }
  const message = 'Contact form: could not save a message (details exclude personal data).'
  try {
    const payload = await getPayloadClient()
    payload.logger.error(details, message)
  } catch {
    console.error(message, details)
  }
}
