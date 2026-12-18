/**
 * Security settings for admin logins that depend on the environment (.env),
 * used by src/payload.config.ts and src/collections/Users.ts.
 *
 * Everything here is a plain function of an `env` object (defaulting to
 * `process.env`), so tests can pass in any combination of variables without
 * changing the real environment.
 *
 * The variables involved:
 *
 *   PAYLOAD_SECRET            Signs login tokens. Checked by checkPayloadSecret.
 *   NEXT_PUBLIC_SERVER_URL    The site's public address, e.g.
 *                             https://shop.example.com. Decides whether the
 *                             login cookie is Secure (https only), which
 *                             websites may use it (trustedAdminOrigins) and
 *                             the link in password-reset emails.
 *   ADMIN_EXTRA_ORIGINS       Optional, comma-separated. Other addresses you
 *                             open the admin from on a production server,
 *                             e.g. "https://www.shop.example.com" or your
 *                             PC's network address when using a phone at home.
 *   ALLOW_FIRST_ADMIN_SIGNUP  "true" lets the admin's "Create first user"
 *                             screen work on a production server. See
 *                             firstAdminSignupAllowed.
 *
 * Full explanation for the store owner: docs/SECURITY-ADMIN.md.
 */

type Env = Record<string, string | undefined>

// -----------------------------------------------------------------------------
// PAYLOAD_SECRET
// -----------------------------------------------------------------------------

/** Shortest PAYLOAD_SECRET accepted: 32 characters (the generator in .env.example makes 64). */
export const PAYLOAD_SECRET_MIN_LENGTH = 32

/**
 * Values copied from templates instead of being replaced. They are public
 * (in .env.example here, and in Payload's own templates), so a site using one
 * effectively has no secret. Compared case-insensitively.
 */
export const PLACEHOLDER_SECRETS = ['replace-with-a-long-random-string', 'YOUR_SECRET_HERE']

/** The command .env.example suggests for making a secret; repeated in error messages. */
export const SECRET_GENERATOR_COMMAND = `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

/**
 * What is wrong with `secret`, or `null` if it is fine.
 *
 * Why it matters: Payload signs every admin login token with PAYLOAD_SECRET.
 * Anyone who knows it can mint tokens. (Payload also checks each token's
 * session id against the database, which makes forging one harder, but the
 * secret is still the key to the whole login system.)
 */
export function checkPayloadSecret(secret: string | undefined): string | null {
  if (!secret) return 'PAYLOAD_SECRET is not set.'
  if (
    PLACEHOLDER_SECRETS.some((placeholder) => placeholder.toLowerCase() === secret.toLowerCase())
  ) {
    return 'PAYLOAD_SECRET is still the placeholder from the example file.'
  }
  if (secret.length < PAYLOAD_SECRET_MIN_LENGTH) {
    return `PAYLOAD_SECRET is too short (${secret.length} characters; at least ${PAYLOAD_SECRET_MIN_LENGTH} needed).`
  }
  return null
}

/**
 * Check PAYLOAD_SECRET when the config loads.
 *
 *   - Production (`next build`, `next start`): a bad secret stops the server
 *     with an error, so the store never runs live with a guessable key.
 *   - Development, tests, scripts: a warning in the terminal, so a fresh
 *     checkout still starts while you set up .env.
 *
 * @returns the secret, so payload.config.ts can use it directly.
 */
export function requirePayloadSecret(env: Env = process.env): string {
  const secret = env.PAYLOAD_SECRET ?? ''
  const problem = checkPayloadSecret(secret)
  if (problem) {
    const help = `${problem} Set PAYLOAD_SECRET in .env to a long random string, for example the output of:\n  ${SECRET_GENERATOR_COMMAND}\nChanging it signs everyone out of the admin.`
    if (env.NODE_ENV === 'production') throw new Error(help)
    console.warn(
      `\n[security] ${help}\n(Only a warning outside production; a production server refuses to start.)\n`,
    )
  }
  return secret
}

// -----------------------------------------------------------------------------
// The site's address: cookie and allowed origins
// -----------------------------------------------------------------------------

/** NEXT_PUBLIC_SERVER_URL parsed, or `null` when it is missing or not a valid http(s) URL. */
export function publicServerURL(env: Env = process.env): URL | null {
  const raw = env.NEXT_PUBLIC_SERVER_URL?.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/**
 * Should the login cookie be marked `Secure` (sent over https only)?
 *
 * Yes whenever the site's address is https. A Secure cookie is never sent
 * over plain http, so even if someone reaches the site through an http link
 * (or a hostile Wi-Fi network downgrades the connection) the login token
 * doesn't travel unencrypted. On http://localhost it must be off, or the
 * browser would never send the cookie back and you couldn't log in.
 */
export function sessionCookieSecure(env: Env = process.env): boolean {
  return publicServerURL(env)?.protocol === 'https:'
}

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1']

/**
 * The websites ("origins", like https://shop.example.com) allowed to use the
 * admin login cookie, for Payload's `csrf` setting.
 *
 * ## What this protects against
 *
 * CSRF (cross-site request forgery): a page on some other site makes your
 * browser send a request to the store's API while you're logged in, and the
 * browser attaches your login cookie. The cookie's `SameSite=Lax` setting
 * already stops most of this in modern browsers. This list is a second lock:
 * Payload ignores the cookie on any request whose `Origin` header is not in
 * the list (see `extractJWT` in node_modules/payload/dist/auth/extractJWT.js).
 * It also tells Payload which addresses it may trust when building links.
 *
 * ## Production only
 *
 * The list is empty (no check) outside production, so `npm run dev` keeps
 * working on whatever address or port you open it at. In production it holds:
 *
 *   - the origin of NEXT_PUBLIC_SERVER_URL;
 *   - for a localhost address, both http://localhost:PORT and
 *     http://127.0.0.1:PORT, since people use them interchangeably;
 *   - anything in ADMIN_EXTRA_ORIGINS (comma-separated).
 *
 * If the admin logs you in but then acts as if you're logged out, you're
 * probably opening it at an address that isn't listed: add it to
 * ADMIN_EXTRA_ORIGINS. docs/SECURITY-ADMIN.md has the details.
 */
export function trustedAdminOrigins(env: Env = process.env): string[] {
  if (env.NODE_ENV !== 'production') return []

  const origins = new Set<string>()
  const site = publicServerURL(env)
  if (site) {
    origins.add(site.origin)
    if (LOOPBACK_HOSTS.includes(site.hostname)) {
      for (const host of LOOPBACK_HOSTS) {
        const variant = new URL(site.origin)
        variant.hostname = host
        origins.add(variant.origin)
      }
    }
  }
  for (const extra of env.ADMIN_EXTRA_ORIGINS?.split(',') ?? []) {
    try {
      if (extra.trim()) origins.add(new URL(extra.trim()).origin)
    } catch {
      console.warn(`[security] Ignoring "${extra.trim()}" in ADMIN_EXTRA_ORIGINS: not a valid URL.`)
    }
  }

  if (origins.size === 0) {
    console.warn(
      "[security] NEXT_PUBLIC_SERVER_URL is not set, so the admin login cookie is accepted from any website origin (SameSite=Lax is the only CSRF protection) and is not marked Secure. Set it to the store's public address, e.g. https://shop.example.com.",
    )
  }
  return [...origins]
}

// -----------------------------------------------------------------------------
// First admin account
// -----------------------------------------------------------------------------

/**
 * May the admin's "Create your first user" screen create an account?
 *
 * On an empty database Payload lets ANYONE who opens /admin create the first
 * account, and ours becomes an admin (see ensureFirstUserIsAdmin in
 * src/collections/Users.ts). That's handy on your own computer, but on a
 * live server it's a race: whoever finds /admin first owns the store.
 *
 *   - Development (`npm run dev`): allowed, as before.
 *   - Production: refused, unless ALLOW_FIRST_ADMIN_SIGNUP=true. Create the
 *     owner's account with `npm run seed` (SEED_ADMIN_EMAIL and
 *     SEED_ADMIN_PASSWORD in .env) instead, or set the variable just long
 *     enough to sign up, then remove it.
 *
 * Only that public screen is affected. An admin who is already logged in
 * can always add users, and the seed script uses the Local API.
 */
export function firstAdminSignupAllowed(env: Env = process.env): boolean {
  return env.NODE_ENV !== 'production' || env.ALLOW_FIRST_ADMIN_SIGNUP === 'true'
}

// -----------------------------------------------------------------------------
// Password-reset email
// -----------------------------------------------------------------------------

/** Escape text for safe use inside HTML (including attribute values). */
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

/**
 * The link in the "reset your password" email.
 *
 * Payload's default builds it from the request's Host header unless that
 * host is on the `csrf`/`cors` lists, and otherwise falls back to a bare
 * path ("/admin/reset/…") that mail apps can't open. Building it from
 * NEXT_PUBLIC_SERVER_URL, which only you control, gives a working link and
 * can never be pointed at another site by a forged Host header (an attack
 * called "password-reset poisoning").
 */
export function passwordResetURL(
  token: string,
  env: Env = process.env,
  adminRoute = '/admin',
): string {
  const base = publicServerURL(env)?.origin ?? ''
  return `${base}${adminRoute}/reset/${encodeURIComponent(token)}`
}

/** Body of the "reset your password" email (Payload's `forgotPassword.generateEmailHTML`). */
export function passwordResetEmailHTML(token: string, env: Env = process.env): string {
  const url = escapeHtml(passwordResetURL(token, env))
  return `<p>Someone (hopefully you) asked to reset the password for your store admin login.</p>
<p><a href="${url}">Choose a new password</a></p>
<p>Or paste this address into your browser:<br>${url}</p>
<p>The link works once and expires in 1 hour. If you didn't ask for this, you can ignore this email: your password stays the same. If it keeps happening, someone may be trying to get into your admin.</p>`
}
