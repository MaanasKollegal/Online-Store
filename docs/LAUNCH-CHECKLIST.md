# Launch checklist (security)

Work through this before the store takes real orders, and look at it again
whenever hosting changes. Each item says **who** does it. Items marked _you_
are account settings that only the repository or account owner can change.
The code side is explained in [SECURITY-HARDENING.md](SECURITY-HARDENING.md).

## 1. GitHub repository settings (you, about 10 minutes)

- [ ] **Turn on two-factor authentication** on your GitHub account, and on
      every account the store depends on: Stripe, the email provider, the
      hosting provider and the domain registrar. A stolen password on any of
      them is worse than most code bugs.
      <https://github.com/settings/security>
- [ ] **Protect `main`.** In Settings → Rules → Rulesets → New branch ruleset,
      target `main` and enable: _Restrict deletions_, _Block force pushes_,
      _Require a pull request before merging_ and, once PR 1 (CI) is merged,
      _Require status checks to pass_ with the **CI result** check.
      <https://github.com/MaanasKollegal/Online-Store/settings/rules>
- [ ] **Dependabot alerts and security updates.** In Settings → Advanced
      Security (or Code security), enable _Dependabot alerts_ and _Dependabot
      security updates_. GitHub then emails you about vulnerable packages and
      opens fix PRs.
      <https://github.com/MaanasKollegal/Online-Store/settings/security_analysis>
- [ ] **Secret scanning and push protection.** On the same page, make sure
      _Secret scanning_ and _Push protection_ are on (free for public
      repositories). A push containing a Stripe key or similar is then
      blocked.
- [ ] **Private vulnerability reporting.** On the same page, enable it. This
      is the "Report a vulnerability" button that [SECURITY.md](../SECURITY.md)
      points to.
- [ ] **Code scanning.** Comes with PR 1 (CodeQL). After it merges, results
      appear under the Security tab.
- [ ] **Decide public or private.** The repository is public today. That's
      fine as long as no secret is ever committed (checked: none so far), and
      public repositories get secret scanning and CodeQL for free. A private
      personal repository loses free code scanning. Change it under
      Settings → General → Danger Zone if you prefer private.

## 2. Secrets and accounts (you, with Claude's help)

- [ ] **A new, strong `PAYLOAD_SECRET` for production.** Generate it on the
      server with
      `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
      Never reuse the development one or the `.env.example` placeholder
      (anyone with it could forge an admin login). The admin-login PR makes
      the server refuse to start with a weak one.
- [ ] **Create your admin account before the site is reachable.** On an empty
      database, the first person to open `/admin` becomes the admin. Either
      run `npm run seed` with `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` set, or
      create the account right after the first start, before sharing the URL.
      The admin-login PR adds a guard, but don't rely on luck.
- [ ] **Use a long, unique admin password** from a password manager, and
      remove any test or old accounts under Admin → Settings → Users.
- [ ] **Stripe live keys only on the server**, in its environment settings
      and never in a file in the repo. Set `STRIPE_LIVE_MODE=true` only there.
      Create the live webhook endpoint and use its own `whsec_` secret.
- [ ] **Email sending.** SMTP password or API key in the server environment
      only. Add SPF, DKIM and DMARC DNS records for the sending domain, so
      nobody can send fake "order confirmation" emails as your store.
- [ ] **Domain registrar:** turn on registrar lock (transfer lock) and 2FA.

## 3. Hosting and HTTPS (Claude can do most of this once hosting is chosen)

- [ ] **HTTPS only**, with automatic certificate renewal, and plain `http://`
      redirecting to `https://`. Caddy and most hosts do both automatically.
- [ ] **`NEXT_PUBLIC_SERVER_URL=https://<your domain>`**, then rebuild. This
      turns on `upgrade-insecure-requests` in the CSP and the admin login's
      CSRF allowlist.
- [ ] **Never expose `next start` directly.** Run it behind the host's proxy
      or Caddy/nginx, and firewall the app port so only the proxy can reach
      it.
- [ ] **Set `TRUSTED_PROXY_COUNT` or `CLIENT_IP_HEADER` for the host** (table
      in [SECURITY-HARDENING.md §5](SECURITY-HARDENING.md#5-finding-the-clients-ip-address)),
      then **run the 11-login `curl` test** from that section. The last
      request must return `429`.
- [ ] **One server process.** The rate limiter counts in memory. If the host
      runs several instances or serverless functions, move the counts to
      Redis first (see the hardening guide).
- [ ] **Run the database on migrations** (`npm run payload migrate:create`)
      before real data, not dev "push" mode (already planned).
- [ ] **Backups.** Back up `online-store.db` and the `media/` folder daily,
      off the server, encrypted (they hold customer names, addresses and
      emails). Test a restore once. Make sure the files aren't readable by
      other users on the server.
- [ ] **Logs.** Know where the server log goes. `[rate-limit]` lines show
      attacks, and the log shouldn't be public.

## 4. Final checks on the live site (Claude)

- [ ] `npm run security:audit` passes (no high or critical issues).
- [ ] <https://securityheaders.com> and <https://observatory.mozilla.org>
      grade the live URL A or better.
- [ ] Browse the store and the admin in Firefox and Safari with DevTools
      open: no `Content Security Policy` errors in the console.
- [ ] Place a test order end to end in Stripe test mode on the live server,
      then switch to live keys.
- [ ] `/admin`, `/api/*` and `/orders/*` return `X-Robots-Tag: noindex`.

## 5. After launch (decide later)

- [ ] **HSTS preload.** Once HTTPS has worked for a few weeks on the domain
      _and every subdomain_, consider adding `preload` to
      `Strict-Transport-Security` and submitting to <https://hstspreload.org>.
      Browsers then never try `http://` at all. It's hard to undo, so it's a
      deliberate decision, not a default.
- [ ] **CSP reports.** Point `CSP_REPORT_URI` at a free report-uri.com (or
      similar) endpoint to hear about blocked scripts on real visitors'
      browsers.
- [ ] **Review this list** whenever you add a third-party service (analytics,
      chat, embeds), change hosting, or add staff accounts.
