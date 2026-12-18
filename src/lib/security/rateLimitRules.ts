/**
 * Which rate limit applies to which request.
 *
 * src/proxy.ts calls `classifyRequest()` for every request it sees and counts
 * it against the returned rule, per client IP (./clientIp.ts), with the
 * limiter in ./rateLimit.ts.
 *
 * The numbers are deliberately generous: they are a safety net against
 * scripts (password guessing, spam, scraping, overload), not a speed limit for
 * real shoppers. A person browsing quickly makes maybe 10–20 page requests a
 * minute; the admin panel makes more API calls, hence its higher allowance.
 * Several shoppers behind one IP (an office, a phone carrier) share a budget,
 * which is another reason not to go lower.
 *
 * Specific features add their own, tighter limits on top, e.g. the Contact
 * form and checkout's per-order limits, and Payload locks an account after
 * repeated wrong passwords (src/collections/Users.ts).
 *
 * To change a limit, edit RATE_LIMIT_RULES below; docs/SECURITY-HARDENING.md
 * explains each one.
 */
import type { RateLimitRule } from './rateLimit'

const MINUTE = 60_000

export const RATE_LIMIT_RULES = {
  /**
   * Logging in and password resets: 10 per 15 minutes per IP. Slows password
   * guessing to ~1,000 tries a day per address (and Payload's account lockout
   * stops it sooner), and stops forgot-password email floods.
   */
  auth: { name: 'auth', limit: 10, windowMs: 15 * MINUTE },
  /** Changes through the REST API (admin saves, uploads metadata, logout): 60/min. */
  apiWrite: { name: 'api-write', limit: 60, windowMs: MINUTE },
  /** Reads from the REST API (the admin panel's lists and forms): 600/min. */
  apiRead: { name: 'api-read', limit: 600, windowMs: MINUTE },
  /**
   * Form submissions on storefront pages: Next.js server actions (add to bag,
   * checkout, Contact form) are POSTs to the page's own URL. 60/min.
   */
  formPost: { name: 'form-post', limit: 60, windowMs: MINUTE },
  /** Page views, including client-side navigation (RSC requests): 300/min. */
  page: { name: 'page', limit: 300, windowMs: MINUTE },
  /**
   * Link prefetches: Next.js fetches pages for links as they scroll into view,
   * so one product grid can trigger dozens at once. Separate, larger budget.
   */
  prefetch: { name: 'prefetch', limit: 900, windowMs: MINUTE },
} as const satisfies Record<string, RateLimitRule>

/**
 * Payload auth endpoints that check a password or send email. Matched on the
 * path after /api/users. `refresh-token` is left out on purpose: the admin
 * panel calls it in the background to keep you logged in.
 */
const AUTH_ENDPOINTS = new Set([
  '/login',
  '/forgot-password',
  '/reset-password',
  '/first-register',
  '/unlock',
])

/**
 * Paths never rate limited:
 * - /api/stripe/webhook: Stripe's servers (Phase 3). Every call is verified
 *   with the webhook signing secret, and Stripe retries in bursts after an
 *   outage, which must not be refused.
 */
const EXEMPT_PATHS = new Set(['/api/stripe/webhook'])

export interface ClassifiableRequest {
  method: string
  pathname: string
  headers: { get(name: string): string | null }
}

/** The rule to count this request against, or null if it isn't limited. */
export function classifyRequest({
  method,
  pathname,
  headers,
}: ClassifiableRequest): RateLimitRule | null {
  if (EXEMPT_PATHS.has(pathname)) return null

  const verb = method.toUpperCase()
  const isRead = verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS'

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    // GraphQL isn't used by the store, but it can log users in (a
    // `loginUsers` mutation), so it gets the login budget whatever the method.
    if (pathname === '/api/graphql' || pathname.startsWith('/api/graphql/')) {
      return RATE_LIMIT_RULES.auth
    }
    if (pathname.startsWith('/api/users/') && !isRead) {
      const endpoint = pathname.slice('/api/users'.length).replace(/\/+$/, '')
      if (AUTH_ENDPOINTS.has(endpoint) || endpoint.startsWith('/verify/')) {
        return RATE_LIMIT_RULES.auth
      }
    }
    return isRead ? RATE_LIMIT_RULES.apiRead : RATE_LIMIT_RULES.apiWrite
  }

  // Everything else is a page (storefront or admin screens).
  if (!isRead) return RATE_LIMIT_RULES.formPost
  if (isPrefetch(headers)) return RATE_LIMIT_RULES.prefetch
  return RATE_LIMIT_RULES.page
}

/** True for Next.js `<Link>` prefetches and browser speculative loads. */
function isPrefetch(headers: ClassifiableRequest['headers']): boolean {
  return (
    headers.get('next-router-prefetch') !== null ||
    headers.get('purpose') === 'prefetch' ||
    (headers.get('sec-purpose') ?? '').includes('prefetch')
  )
}

/**
 * RATE_LIMIT in .env:
 *   on      refuse requests over the limit with 429 (default in production)
 *   report  count and log "would have refused", but let everything through
 *           (default in development, so repeated local test runs and hot
 *           reloads never lock you out)
 *   off     don't count at all
 */
export type RateLimitMode = 'on' | 'report' | 'off'

export function rateLimitMode(
  env: { RATE_LIMIT?: string; NODE_ENV?: string } = process.env,
): RateLimitMode {
  const value = env.RATE_LIMIT?.trim().toLowerCase()
  if (value === 'on' || value === 'report' || value === 'off') return value
  return env.NODE_ENV === 'production' ? 'on' : 'report'
}
