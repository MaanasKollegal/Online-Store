# Security hardening: how it works

A technical guide to the site-wide protections: HTTP security headers, the
Content Security Policy, rate limiting, client IP detection, upload checks,
dependency scanning and secrets. [SECURITY.md](../SECURITY.md) has the short
overview, and [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) lists what to switch
on before going live.

Contents:

1. [Request flow](#1-request-flow)
2. [Security headers](#2-security-headers)
3. [Content Security Policy](#3-content-security-policy)
4. [Rate limiting](#4-rate-limiting)
5. [Finding the client's IP address](#5-finding-the-clients-ip-address)
6. [Uploads](#6-uploads)
7. [Dependencies](#7-dependencies)
8. [Secrets](#8-secrets)
9. [Settings reference](#9-settings-reference)
10. [Tests](#10-tests)
11. [Troubleshooting](#11-troubleshooting)
12. [Related work](#related-work)

---

## 1. Request flow

```text
Browser
  │  HTTPS (terminated by your host or reverse proxy, which appends the
  │  visitor's IP to X-Forwarded-For)
  ▼
next start (one Node.js process)
  │
  ├─ next.config.ts headers()  ── fixed security headers on EVERY response
  │                               (pages, API, images, JS, CSS)
  │
  ├─ src/proxy.ts               ── runs for pages, API and form posts
  │    │                           (skips /_next/static, /_next/image,
  │    │                            /api/media and files with an extension)
  │    ├─ 1. rate limit: classify request → count per client IP → 429?
  │    └─ 2. pages only: new nonce → Content-Security-Policy header
  │                                 + nonce passed to Next.js for its <script>s
  ▼
App Router page / server action / Payload REST API
  └─ access control and validation in each collection and action
     (always the final say; the proxy is an extra layer)
```

Next.js 16 renamed "middleware" to **proxy** (`src/proxy.ts`, Node.js runtime).
The official docs ship with the package:
`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md`.

Why both `next.config.ts` and `src/proxy.ts`? Headers that never change are
cheapest in `next.config.ts`, and they also reach files the proxy skips. The
CSP must change on every request (it carries a nonce) and rate limiting needs
code, so those live in the proxy.

---

## 2. Security headers

Source: `src/lib/security/headers.ts`, applied in `next.config.ts`.

| Header                              | Value                                                                            | What it stops                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Strict-Transport-Security`         | `max-age=63072000; includeSubDomains`                                            | Downgrading to plain HTTP ("SSL stripping" on public Wi-Fi). Browsers remember it for 2 years. Ignored over plain http, so localhost is unaffected. |
| `X-Content-Type-Options`            | `nosniff`                                                                        | Browsers guessing a file is HTML or JS when we said it's an image.                                                                                  |
| `X-Frame-Options`                   | `SAMEORIGIN`                                                                     | Clickjacking: another site framing `/admin` and tricking you into clicking. Same as CSP `frame-ancestors 'self'`, for older browsers.               |
| `Referrer-Policy`                   | `strict-origin-when-cross-origin`                                                | Full URLs, including the secret order-page token, leaking to other sites. They only get our domain.                                                 |
| `Permissions-Policy`                | camera, microphone, geolocation, payment, USB, serial, Bluetooth, Topics all off | Injected code (or an embedded frame) asking for features the store never uses.                                                                      |
| `Cross-Origin-Opener-Policy`        | `same-origin`                                                                    | Pages in other tabs getting a handle on our window (tabnabbing, cross-window leaks).                                                                |
| `X-Permitted-Cross-Domain-Policies` | `none`                                                                           | Legacy Flash/PDF cross-domain policy files.                                                                                                         |
| _(removed)_ `X-Powered-By`          | `poweredByHeader: false`                                                         | Advertising the framework to people scanning for known bugs.                                                                                        |

Per path:

| Path        | Extra headers                                                     | Why                                                                                                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/orders/*` | `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: same-origin` | The URL is the order's password. `same-origin` and not `no-referrer`, because with `no-referrer` browsers send `Origin: null` on the page's own form posts and Next.js rejects the server action (the "Pay now" button) as a CSRF attempt. |
| `/admin/*`  | `X-Robots-Tag: noindex, nofollow`                                 | Keeps the admin out of search results.                                                                                                                                                                                                     |
| `/api/*`    | `X-Robots-Tag: noindex, nofollow`                                 | The same, for the API.                                                                                                                                                                                                                     |

**Deliberately not set:**

- `Cross-Origin-Embedder-Policy` and `Cross-Origin-Resource-Policy`. They'd
  stop email clients and link-preview tools from loading product photos, for
  no gain on a store without cross-origin isolation needs.
- `X-XSS-Protection`. It's obsolete, and the old filter it switched on could
  itself be abused. The CSP replaces it.
- HSTS `preload`. Getting onto the browser preload list is hard to undo. It's
  in the launch checklist as a decision for after launch, once HTTPS has been
  stable for a while.

**Check it:** `curl -sI http://localhost:3000/ | sort` locally, and
<https://securityheaders.com> or <https://observatory.mozilla.org> once the
site is public (aim for an A).

---

## 3. Content Security Policy

Source: `src/lib/security/csp.ts`, applied in `src/proxy.ts` to every page
(storefront and admin). API responses are JSON, so they get no CSP.

### The policy (production)

```text
default-src 'self';
script-src 'self' 'nonce-<random per request>' 'strict-dynamic';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self';
media-src 'self' blob:;
worker-src 'self' blob:;
manifest-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self' https://checkout.stripe.com;
frame-ancestors 'self'
[; upgrade-insecure-requests]   when NEXT_PUBLIC_SERVER_URL is https
[; report-uri <CSP_REPORT_URI>]  when set
```

On `/admin/*` there's one extra `script-src` entry: the SHA-256 hash of
Payload's inline theme script (see below). In `next dev` the policy also
allows `'unsafe-eval'`, which React uses to rebuild error stacks, and `ws:`
for hot reload.

### How the nonce works

1. `src/proxy.ts` makes 16 random bytes (`crypto.getRandomValues`) per
   request, base64-encodes them, and puts `'nonce-…'` into the policy.
2. It sends the policy to the browser as the `Content-Security-Policy`
   response header, and also adds it to the request that Next.js renders
   (`NextResponse.next({ request: { headers } })`).
3. While rendering, Next.js reads the nonce from that request header
   (`node_modules/next/dist/server/app-render/get-script-nonce-from-header.js`)
   and stamps `nonce="…"` on every `<script>` it writes: React, the page
   bundles and the inline RSC data.
4. `'strict-dynamic'` lets those trusted scripts load more chunks. A
   `<script>` injected by an attacker has no nonce, so the browser refuses it.

This only works on pages rendered per request. The storefront is
(`export const dynamic = 'force-dynamic'` in `src/app/(frontend)/layout.tsx`),
and so is the admin. **If a page is ever made static or ISR**, its HTML is
built once without a nonce and its scripts would be blocked. Keep pages
dynamic, or switch that page to hash-based CSP.

### Why `style-src 'unsafe-inline'`

React `style={{…}}` props become `style=""` attributes (next/image, the brand
colour variable on `<html>`), and the Payload admin uses them throughout. A
nonce can't cover attributes. CSS can't run JavaScript in modern browsers, so
the remaining risk is visual defacement, not data theft. This is the usual
trade-off for React apps, and it's what Next.js's own guide does.

### Payload's inline theme script

When the browser doesn't send the `Sec-CH-Prefers-Color-Scheme` hint (Firefox
and Safari don't; Chrome does), Payload's admin layout writes a small inline
`<script>` without a nonce. It sets dark or light mode before the first paint
(`node_modules/@payloadcms/next/dist/layouts/Root/ResolveThemeOnClient.js`).
The policy allows exactly that script by its hash
(`ADMIN_INLINE_SCRIPT_HASHES` in `csp.ts`).

`tests/int/security-headers.int.spec.ts` renders Payload's component and
compares the hash. If a Payload upgrade changes the script, that test fails
and prints the new hash to paste in. Until then nothing breaks: Firefox and
Safari users in dark mode would just see a light flash and a console warning.

### Adding a third-party service

Anything the browser loads from another domain is blocked until it's added.
That covers analytics, a chat widget, Stripe.js or Elements, YouTube or
Instagram embeds, Google Fonts, and the Monaco editor that Payload uses for
`json`/`code` fields (it loads from `cdn.jsdelivr.net`). To add one:

1. Set `CSP_MODE=report-only`, restart, and use the feature. The browser
   console lists every `Refused to load…` with the directive.
2. Add the exact origins to the matching directive in
   `buildContentSecurityPolicy()` (e.g. `https://js.stripe.com` to
   `script-src` and `frame-src`). Never add `*`, `https:` or
   `'unsafe-inline'` to `script-src`.
3. Update `tests/int/security-headers.int.spec.ts`, go back to
   `CSP_MODE=enforce`, and run the e2e suite.

### Modes

`CSP_MODE=enforce` is the default. `report-only` sends
`Content-Security-Policy-Report-Only`, so nothing is blocked and violations
only show in the console (and at `CSP_REPORT_URI` if set). `off` sends no CSP
and is an emergency switch. All three are read from the environment at
runtime, so a restart is enough and no rebuild is needed.

---

## 4. Rate limiting

Sources: `src/lib/security/rateLimit.ts` (the limiter),
`src/lib/security/rateLimitRules.ts` (which request gets which limit) and
`src/proxy.ts` (applies them).

### Limits per client IP

| Rule        | Requests                                                                                                                 | Limit       | Why                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| `auth`      | `POST /api/users/login`, `forgot-password`, `reset-password`, `first-register`, `unlock`, `verify/*`; any `/api/graphql` | 10 / 15 min | Password guessing and forgot-password email floods. GraphQL can log in too, and the store doesn't use it.                |
| `api-write` | Other non-GET `/api/*` (admin saves, logout, `refresh-token`)                                                            | 60 / min    | Scripted writes. `refresh-token` is here, not in `auth`, so the admin never gets logged out by the limit.                |
| `api-read`  | `GET`/`HEAD`/`OPTIONS` `/api/*`                                                                                          | 600 / min   | Scraping and overload. The admin panel is chatty, hence the high number.                                                 |
| `form-post` | Non-GET to any page: Next.js server actions (add to bag, checkout, Contact form)                                         | 60 / min    | Order and contact spam, and checkout abuse. Checkout and Contact have their own tighter limits on top.                   |
| `page`      | Page views, including client-side navigation                                                                             | 300 / min   | Scraping and denial of service. A fast human makes 10 to 20 a minute.                                                    |
| `prefetch`  | Requests with `Next-Router-Prefetch` or `Sec-Purpose: prefetch`                                                          | 900 / min   | `<Link>` prefetches when a product grid scrolls into view (dozens at once).                                              |
| _(none)_    | `/api/stripe/webhook`                                                                                                    | not limited | Stripe's own servers. Every call is signature-verified, and Stripe retries in bursts after an outage.                    |
| _(skipped)_ | `/_next/static`, `/_next/image`, `/api/media/*`, files with an extension                                                 | not limited | Static files. `/api/media` must skip the proxy: Next.js cuts proxied request bodies at 10 MB, which would break uploads. |

The numbers are a safety net against scripts, not a speed limit for shoppers.
Several shoppers behind one IP address (an office, a mobile carrier) share
one budget, which is why they aren't lower. To change one, edit
`RATE_LIMIT_RULES`.

Payload also locks an account for 10 minutes after 5 wrong passwords (its
default). The IP limit stops one attacker trying many accounts. The lockout
stops many IPs trying one account.

### The algorithm

It's a **sliding-window counter**. For each client and rule, three numbers
are kept: the current fixed window's count, the previous window's count, and
the window start. The rate over the last full window is estimated as
`previous × (unexpired share of previous window) + current`. That's the same
approximation Cloudflare uses: smooth, with no double burst at window edges,
and tiny memory.

- Refused requests aren't counted, so a client that backs off gets back in as
  soon as its rate drops. Hammering while blocked doesn't extend the block.
- `Retry-After` is calculated from the counts (the tests check it's long
  enough).
- Memory is capped at 20,000 tracked clients. When full, expired entries go
  first, then the least recently seen. A flood of fake IPs can make it forget
  clients early, but it can't exhaust memory.

### What a blocked client sees

- **API and server actions:** `429` with JSON in Payload's error shape,
  `{"errors":[{"message":"Too many requests. Please wait about 7 minutes and try again."}]}`,
  so the admin login form shows it as a toast (screenshot:
  `docs/screenshots/security-admin-login-429.jpg`).
- **Pages:** `429` with a small HTML page ("Slow down a little") that has no
  scripts.
- **Headers:** `Retry-After`, plus the IETF draft headers
  `RateLimit-Policy: "auth";q=10;w=900` and `RateLimit: "auth";r=0;t=472`.
- **Server log:** at most one line a minute per client and rule:
  `[rate-limit] refused (429): rule=auth limit=10/900s client=203.0.113.7 path=/api/users/login`.

### Modes

`RATE_LIMIT=on` (default in production) blocks. `report` (default in
`next dev`) counts and logs `would refuse` but blocks nothing, so repeated
local test runs never lock you out. `off` doesn't count at all.

### Limits of this design

The counts live in the server's memory. That's right for this store today:
one Node.js process and SQLite. **If the store ever runs on several servers
or serverless functions**, each counts separately. Then move the counters to
Redis or Upstash (only `SlidingWindowLimiter` changes), or use your host's
firewall or rate-limit rules (Cloudflare WAF, for example). A restart also
resets all counts.

---

## 5. Finding the client's IP address

Source: `src/lib/security/clientIp.ts`. One shared helper, also used by the
checkout limits and the admin login checks.

Next.js code never sees the TCP connection, only headers. `next start` adds
`X-Forwarded-For: <socket address>` only when the header is missing
(`node_modules/next/dist/server/base-server.js` uses `??=`), so whatever a
client sends is passed through. A reverse proxy appends the address it saw:

```text
X-Forwarded-For: <anything the client typed>, <real IP, added by your proxy>
```

So the helper counts from the right. With `TRUSTED_PROXY_COUNT=N` (default 1)
the client is the Nth entry from the right. The left-most entry, which most
tutorials use, is attacker-controlled: rotating it would dodge every per-IP
limit. IPv6 clients are keyed by their /64 network, because one connection
can rotate addresses inside it.

**Settings per host** (decide when we pick hosting):

| Setup                                                              | Setting                                                                                                                                         |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| One reverse proxy (Caddy, nginx, Render, Railway, a load balancer) | `TRUSTED_PROXY_COUNT=1` (default). nginx needs `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, and Caddy does it automatically. |
| CDN in front of a proxy (e.g. Cloudflare → nginx → app)            | `TRUSTED_PROXY_COUNT=2`, or `CLIENT_IP_HEADER=cf-connecting-ip` if the origin only accepts Cloudflare's IPs.                                    |
| Fly.io                                                             | `CLIENT_IP_HEADER=fly-client-ip`                                                                                                                |
| Vercel                                                             | `CLIENT_IP_HEADER=x-real-ip`                                                                                                                    |
| `next start` exposed directly to the internet                      | **Don't.** Nothing can be trusted then. Put Caddy in front (it also gives you HTTPS).                                                           |

**Check it after deploying.** From your own computer, send 11 wrong logins
with a fake header. The 11th must be refused:

```bash
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "%{http_code} " -X POST https://YOUR-DOMAIN/api/users/login \
    -H "X-Forwarded-For: 1.2.3.$i" -H "Content-Type: application/json" \
    -d '{"email":"nobody@example.com","password":"wrong"}'
done   # expect: 401 401 ... 401 429
```

If every request returns `401`, the setting trusts a header the client
controls. If your normal browsing gets `429`, every visitor shares one IP (the
proxy's), and you need a higher `TRUSTED_PROXY_COUNT` or `CLIENT_IP_HEADER`.

---

## 6. Uploads

Source: `src/collections/Media.ts`. Only admins can upload. Payload 3.96 and
sharp do most of the work, and this project adds the allowlist.

| Check                                                                        | By                                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Only `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/gif`      | `mimeTypes` allowlist (was `image/*`, which included SVG)                             |
| Real type detected from the file's bytes (magic numbers), not its name       | Payload `checkFileRestrictions` (`file-type`)                                         |
| HTML, scripts and executables always refused, even when renamed              | Payload's restricted list                                                             |
| SVGs with scripts refused, and any SVG served with `script-src 'none'`       | Payload (moot now that SVG is refused)                                                |
| File names sanitised, and `../` path tricks refused when serving             | Payload                                                                               |
| Max 20 MB per file                                                           | Payload's multipart default                                                           |
| Images over about 268 megapixels refused (decompression bombs)               | sharp's `limitInputPixels` default                                                    |
| EXIF stripped (GPS location, camera serial) from the original and every size | Every original is re-encoded by sharp (`resizeOptions`), and `withMetadata` stays off |

`tests/int/security-uploads.int.spec.ts` checks each of these: photos pass,
SVG (harmless or scripted), HTML disguised as `.jpg` and PDF are refused, and
a JPEG with GPS EXIF comes out clean.

Logos must be PNG or WebP now. iPhones convert HEIC to JPEG automatically when
the site only accepts these types.

---

## 7. Dependencies

`npm audit` before this change found 11 issues: 1 critical, 4 high and 6
moderate. After it, there are 5 moderate, which all come from the same one:

| Package             | Severity | Fix                                                                                                                                                                                                                                                                                                       |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sharp` 0.35.4      | High     | **Upgraded to 0.35.6.** The librsvg bug (GHSA-wq5f-xc86-pv6w) was reachable through image processing.                                                                                                                                                                                                     |
| `happy-dom` 20.14.6 | High ×2  | **`overrides` → `^21.0.4`.** It comes in through Payload's rich text (`@lexical/headless`), which still asks for `^20.9`. It's only used to convert HTML to rich text, which the store doesn't do, and 21.x was tested with `withDOM`. Remove the override once Payload ships `@lexical/headless` ≥ 0.54. |
| `vitest` 4.0.18     | Critical | **Upgraded to 4.1.12.** Only exploitable with the Vitest UI server running (dev only).                                                                                                                                                                                                                    |
| `esbuild` ≤ 0.24.2  | Moderate | **Accepted, no fix exists.** It's pulled in by `drizzle-kit` → `@esbuild-kit/*` (deprecated) inside `@payloadcms/db-sqlite`. The bug needs esbuild's dev _server_ running, and nothing here starts it. Revisit when Payload updates drizzle-kit.                                                          |

`npm run security:audit` runs `npm audit --audit-level=high`. It fails only on
high or critical issues, so the accepted moderate one doesn't make it red.
Run it after any dependency change. Dependabot's weekly version-update PRs
start once PR 1's `.github/dependabot.yml` is on `main`. Alerts and automatic
security-fix PRs need the repository settings in the launch checklist.

---

## 8. Secrets

- All history (99 commits, every branch) was scanned on 2026-12-18 for Stripe
  (`sk_`/`rk_`/`whsec_`), AWS, GitHub, Slack, Google, Resend and SendGrid key
  patterns, private keys and `KEY=value` lines. Only placeholders and the
  obviously fake test keys in `tests/helpers/fakeStripe.ts` were found.
- `.env` is git-ignored, and `.env.example` holds placeholders only.
- `PAYLOAD_SECRET` signs admin login tokens. Anyone who knows it can forge an
  admin login, and `.env.example` is public, so its placeholder must never
  run in production. The admin-login PR adds a start-up check that refuses
  short or placeholder secrets in production.
- Re-scan any time:

```bash
git log --all -p | grep -nE 'sk_(live|test)_[0-9A-Za-z]{10,}|rk_(live|test)_[0-9A-Za-z]{10,}|whsec_[0-9A-Za-z]{10,}|AKIA[0-9A-Z]{16}|gh[pousr]_[0-9A-Za-z]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY'
```

- GitHub secret scanning with push protection (free on public repositories)
  blocks a push that contains a known key format. See the launch checklist.

---

## 9. Settings reference

All are optional, and all are read from the environment at runtime (restart
after changing). They're also documented in `.env.example`.

| Variable              | Default                     | Values                          | Effect                                                      |
| --------------------- | --------------------------- | ------------------------------- | ----------------------------------------------------------- |
| `TRUSTED_PROXY_COUNT` | `1`                         | `0`–`10`                        | Which `X-Forwarded-For` entry from the right is the client. |
| `CLIENT_IP_HEADER`    | unset                       | a header name                   | Read the client IP from this header instead.                |
| `RATE_LIMIT`          | `on` (prod), `report` (dev) | `on`, `report`, `off`           | Block, only log, or skip rate limiting.                     |
| `CSP_MODE`            | `enforce`                   | `enforce`, `report-only`, `off` | Block, only report, or skip the CSP.                        |
| `CSP_REPORT_URI`      | unset                       | an `https://` URL               | Browsers POST CSP violation reports there.                  |

---

## 10. Tests

| File                                        | What                                                                                                                                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/int/security-client-ip.int.spec.ts`  | IP parsing, right-to-left counting, spoofing attempts, IPv6 /64 keys, bad input.                                                                                                                                                    |
| `tests/int/security-rate-limit.int.spec.ts` | The sliding window with a fake clock (limits, back-off, Retry-After, memory cap), the request → rule table, and modes.                                                                                                              |
| `tests/int/security-headers.int.spec.ts`    | CSP directives, nonces, modes, the Payload theme-script hash, the fixed headers, the proxy matcher, and the proxy itself (CSP on pages, 429 after 10 logins, spoofing doesn't help).                                                |
| `tests/int/security-uploads.int.spec.ts`    | Allowed and refused uploads, and EXIF stripping.                                                                                                                                                                                    |
| `tests/e2e/security.e2e.spec.ts`            | Real server: headers on pages, API, admin and orders, every `<script>` carrying the nonce, inline scripts covered by hashes, and **no CSP violations** while browsing the store and using the admin (including the upload preview). |

The rest of the e2e suite also runs with the CSP enforced (and, against a
production server, rate limits on). If the policy ever blocked the scripts
that make buttons work, the shopping-journey tests would fail.

---

## 11. Troubleshooting

**Something in the browser stopped working.** Open DevTools → Console. A CSP
block reads `Refused to … because it violates the following Content Security
Policy directive: "…"`. Fix it as in
[Adding a third-party service](#adding-a-third-party-service). In an
emergency, set `CSP_MODE=report-only` and restart.

**A real customer got "Too many requests".** Check the server log for
`[rate-limit]` lines, look at the `client=` value, then:

- If it's the same IP for everyone (your proxy's address), the IP setting is
  wrong. See [section 5](#5-finding-the-clients-ip-address).
- If a busy shared network really is that active, raise that rule in
  `RATE_LIMIT_RULES`.
- To unblock everyone now, restart the server (counts are in memory), or set
  `RATE_LIMIT=report` while you investigate.

**My own test runs get 429.** That happens with `npm start` locally after
many logins. Use `npm run dev` (report mode), or `RATE_LIMIT=off npm start`.

**Uploading a logo fails.** SVG isn't accepted. Export the logo as PNG or
WebP.

---

## Related work

Security is spread over four pull requests so each stays reviewable:

- **This one (site-wide):** headers, CSP, rate limiting, client IP helper,
  upload allowlist, dependency fixes, these docs.
- **Admin login and access:** `csrf` allowlist, secure cookies on HTTPS,
  GraphQL off, password policy, lockout settings, first-admin signup guard,
  `PAYLOAD_SECRET` start-up check (`src/payload.config.ts`,
  `src/collections/Users.ts`). Explained in `docs/SECURITY-ADMIN.md` in that
  PR.
- **Checkout and payments abuse (PR 8):** orders per email and IP, a cap on
  open unpaid orders (`src/lib/orders/`), explained in
  `docs/SECURITY-CHECKOUT.md`. It uses the same `src/lib/security/clientIp.ts`,
  and the file is identical in both PRs, so they merge cleanly in either
  order.
- **CI (PR 1):** CodeQL code scanning, Dependabot config, branch-protection
  check.

PR 3 (info pages) has its own Contact-form rate limiter that reads the
_first_ `X-Forwarded-For` entry. When it's merged, switch it to
`getClientIp()` from `src/lib/security/clientIp.ts`.
