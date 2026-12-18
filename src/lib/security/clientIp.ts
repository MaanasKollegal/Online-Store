/**
 * Which IP address a request came from, for rate limiting and abuse checks.
 *
 * SHARED FILE: the site-wide rate limiter (src/proxy.ts), the checkout limits
 * and the admin login checks all import this one helper, so every part of the
 * store agrees on "who is this client". Change it in one place only, and keep
 * the copies in other open pull requests byte-for-byte identical.
 *
 * ---------------------------------------------------------------------------
 * Why this is not just `X-Forwarded-For.split(',')[0]`
 * ---------------------------------------------------------------------------
 * Next.js route handlers, server actions and src/proxy.ts never see the TCP
 * socket, only headers. `next start` adds `X-Forwarded-For: <socket address>`
 * only when the header is missing (node_modules/next/dist/server/base-server.js
 * uses `??=`), so any value a client sends is passed through untouched.
 *
 * A reverse proxy (nginx, Caddy, Render, Railway, Fly, a load balancer, ...)
 * APPENDS the address it saw to whatever the client sent:
 *
 *     X-Forwarded-For: <anything the client typed>, <real client IP>
 *                                                     ^ added by our proxy
 *
 * So the FIRST entry is attacker-controlled (rotating it would bypass every
 * per-IP limit), and the trustworthy entry is counted from the RIGHT: with N
 * trusted proxies in front of the app, the client is the Nth entry from the
 * right. That is what TRUSTED_PROXY_COUNT configures.
 *
 * ---------------------------------------------------------------------------
 * Configuration (.env, see SECURITY.md and docs/SECURITY-HARDENING.md)
 * ---------------------------------------------------------------------------
 *   TRUSTED_PROXY_COUNT  How many reverse proxies sit in front of `next start`.
 *                        0 or 1 (default 1) → last entry. 2 → second from the
 *                        right (e.g. CDN → nginx → app), and so on.
 *                        With 0 proxies (app exposed directly) the last entry
 *                        is the socket address unless the client sent its own
 *                        header, so ALWAYS run production behind a proxy.
 *   CLIENT_IP_HEADER     Optional. Name of a single-value header that your
 *                        host overwrites on every request, e.g.
 *                        `cf-connecting-ip` (Cloudflare), `fly-client-ip`
 *                        (Fly.io), `x-real-ip` (nginx with real_ip, Vercel).
 *                        When set, it wins over X-Forwarded-For. Only use it
 *                        if clients cannot reach the app without going
 *                        through that host, or they can forge it too.
 *
 * The functions are pure (headers and env in, string out) so they work in the
 * proxy, in server actions (`await headers()`), in route handlers and in tests.
 */

/** Returned when no usable address is found. All such requests share one bucket. */
export const UNKNOWN_IP = 'unknown'

/** Minimal header reader: `Headers`, `ReadonlyHeaders` from next/headers, or a test double. */
export interface HeaderReader {
  get(name: string): string | null
}

/** Environment variables this module reads. Passing them in keeps tests independent of process.env. */
export interface ClientIpEnv {
  TRUSTED_PROXY_COUNT?: string
  CLIENT_IP_HEADER?: string
}

/**
 * The client's IP address as a normalised string (lower-case, no port, no
 * brackets, IPv4-mapped IPv6 unwrapped), or UNKNOWN_IP.
 *
 * @example
 *   // Behind one proxy (default):
 *   getClientIp(new Headers({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })) // '203.0.113.7'
 */
export function getClientIp(
  headers: HeaderReader,
  env: ClientIpEnv = process.env as ClientIpEnv,
): string {
  // 1. A dedicated header from the hosting platform, if configured.
  const headerName = env.CLIENT_IP_HEADER?.trim().toLowerCase()
  if (headerName) {
    const value = headers.get(headerName)
    // Some platforms send a list here too; take the first, as they define it.
    const ip = normaliseIp(value?.split(',')[0] ?? '')
    if (ip) return ip
  }

  // 2. X-Forwarded-For, counted from the right.
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    const entries = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (entries.length > 0) {
      const hops = Math.max(1, parseProxyCount(env.TRUSTED_PROXY_COUNT))
      // Fewer entries than proxies means the request skipped some proxy, or the
      // setting is wrong: use the left-most entry rather than throwing.
      const index = Math.max(0, entries.length - hops)
      const ip = normaliseIp(entries[index])
      if (ip) return ip
    }
  }

  return UNKNOWN_IP
}

/**
 * The key to count requests under. Same as the IP for IPv4. For IPv6 it is the
 * /64 network, because one home or phone connection gets a whole /64 and can
 * switch addresses inside it at will (privacy addresses), which would
 * otherwise reset its limits.
 *
 * @example rateLimitKey('2001:db8:1:2:aaaa::1') // '2001:db8:1:2::/64'
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const groups = expandIpv6(ip)
  if (!groups) return ip
  // Drop leading zeros so keys read like normal addresses in logs.
  const prefix = groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, ''))
  return `${prefix.join(':')}::/64`
}

// ---------------------------------------------------------------------------
// Internals (exported for tests)
// ---------------------------------------------------------------------------

/** TRUSTED_PROXY_COUNT as a small non-negative integer; default 1. */
export function parseProxyCount(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 1
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0 || n > 10) return 1
  return n
}

/**
 * Cleans one address: strips spaces, quotes, `[...]` brackets and ports,
 * unwraps `::ffff:1.2.3.4`, lower-cases. Returns '' for anything that is not
 * a plausible IPv4/IPv6 address (e.g. `unknown`, `_hidden`, garbage), so a
 * client cannot invent arbitrary bucket names.
 */
export function normaliseIp(raw: string): string {
  let ip = raw.trim().replace(/^"|"$/g, '').toLowerCase()
  if (!ip) return ''

  // [2001:db8::1]:443 → 2001:db8::1
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip)
  if (bracketed) ip = bracketed[1]
  // 203.0.113.7:51234 → 203.0.113.7 (exactly one colon means IPv4 + port)
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'))

  // Zone index (fe80::1%eth0) is local-only information.
  ip = ip.replace(/%.*$/, '')

  // ::ffff:203.0.113.7 → 203.0.113.7 (Node reports IPv4 clients this way on dual-stack sockets)
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip)
  if (mapped) ip = mapped[1]

  if (isIpv4(ip)) return ip
  if (expandIpv6(ip)) return ip
  return ''
}

function isIpv4(ip: string): boolean {
  const parts = ip.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/**
 * The eight 4-digit groups of an IPv6 address, or null if it isn't one.
 * Handles `::` compression and a trailing embedded IPv4 (`::ffff:1.2.3.4`).
 */
export function expandIpv6(ip: string): string[] | null {
  if (!ip.includes(':') || ip.length > 45) return null

  let address = ip
  // Embedded IPv4 at the end counts as two groups.
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)
  if (v4) {
    if (!isIpv4(v4[1])) return null
    const [a, b, c, d] = v4[1].split('.').map(Number)
    address =
      address.slice(0, -v4[1].length) +
      `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }

  const halves = address.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => g.padStart(4, '0'))
}
