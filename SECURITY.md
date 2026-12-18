# Security policy

This is the code of a small online store (clothing, sauces and jewelry) built
with Next.js and Payload CMS. It takes orders, stores customers' names,
addresses and emails, and will take card payments through Stripe. This page
says how to report a problem and gives an overview of how the store is
protected. The technical detail is in
[docs/SECURITY-HARDENING.md](docs/SECURITY-HARDENING.md), and the things to do
before going live are in [docs/LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md).

## Reporting a vulnerability

Please **don't open a public issue** for a security problem, because that tells
everyone about it before it's fixed.

Report it privately through GitHub instead: on the repository page, open
**Security → Report a vulnerability**. Only the store owner sees the report.
(Turning on that button is a one-time setting, listed in the launch
checklist.)

Please include what you found, the steps to reproduce it, and what an attacker
could do with it. You'll get a reply within a week. This is a one-person
business, so there's no bug bounty, but every good-faith report is
appreciated and credited if you'd like.

Please don't run automated scanners or load tests against the live store,
don't access other people's orders or data, and don't use social engineering
on the owner or customers.

## Supported versions

Only the `main` branch, which is what runs in production, gets security
fixes.

## How the store is protected

| Area                   | Protection                                                                                                                                                                                                                    | Where                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Browser security       | HTTPS-only (HSTS), no MIME sniffing, no framing by other sites (clickjacking), private referrers, unused browser features switched off, no `X-Powered-By`                                                                     | `next.config.ts`, `src/lib/security/headers.ts`  |
| Injected scripts (XSS) | Content Security Policy with a fresh random nonce per page: only the store's own scripts run, and nothing can send data to other sites                                                                                        | `src/proxy.ts`, `src/lib/security/csp.ts`        |
| Floods and guessing    | Per-IP rate limits on logins and password resets (10 per 15 minutes), API reads and writes, form posts, page views and prefetches. Returns `429 Too Many Requests` with `Retry-After`                                         | `src/proxy.ts`, `src/lib/security/rateLimit*.ts` |
| Client IP              | Taken from the right end of `X-Forwarded-For` (or one header your host sets), never the forgeable left end. IPv6 is grouped by /64                                                                                            | `src/lib/security/clientIp.ts`                   |
| Uploads                | Admin only. JPEG, PNG, WebP, AVIF and GIF only, checked by file content rather than the name. SVG, HTML, scripts and executables are refused. Max 20 MB. Photos are re-encoded, which strips EXIF data including GPS location | `src/collections/Media.ts`                       |
| Access control         | Every collection has explicit access rules. The REST API can't create orders, and Contact messages (PR 3) can only be read by an admin                                                                                        | `src/access/`, `src/collections/`                |
| Admin login            | Payload's signed, `HttpOnly`, `SameSite` session cookie, account lockout (Payload's default is 10 minutes after 5 wrong passwords), and the IP rate limit above                                                               | `src/collections/Users.ts`                       |
| Payments               | Stripe hosted Checkout, so card numbers never touch this server. Webhooks are verified with the signing secret, and amounts are re-checked before an order is marked paid                                                     | `src/lib/payments/stripe/` (Phase 3)             |
| Secrets                | Only in `.env`, which is git-ignored. `.env.example` holds placeholders only. All history was scanned on 2026-12-18 and no real key has ever been committed                                                                   | `.gitignore`, `.env.example`                     |
| Dependencies           | Exact versions in `package-lock.json`, `npm run security:audit` (fails on high or critical), Dependabot alerts and weekly update PRs, and CodeQL code scanning in CI                                                          | `package.json`, `.github/`                       |
| Customer data          | The database and uploaded photos stay out of git (`*.db`, `/media`). Order pages use unguessable tokens and are `noindex`                                                                                                     | `.gitignore`, `src/lib/orders/token.ts`          |

Some rows depend on other pull requests landing (Stripe in Phase 3, the admin
login hardening, the checkout abuse limits, and CI with CodeQL). See
[docs/SECURITY-HARDENING.md](docs/SECURITY-HARDENING.md#related-work) for
which.

## Rules for contributors (people and AI assistants)

- Never commit secrets, real customer data, `.env`, database files or the
  `media/` folder. If a secret is ever committed, treat it as leaked: revoke
  and replace it first, then clean up history.
- Never put a secret in a `NEXT_PUBLIC_*` variable. Those are copied into the
  JavaScript every visitor downloads.
- New third-party scripts, fonts, iframes or API calls from the browser need
  a deliberate change to the CSP in `src/lib/security/csp.ts`. Don't weaken it
  globally (no `'unsafe-inline'` scripts, no `*`).
- Server actions and route handlers must check permissions and validate
  input themselves. The proxy's rate limits and CSP are an extra layer, not a
  replacement.
- Run `npm run security:audit` when you change dependencies.
