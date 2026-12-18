# Admin login and access security

How the store protects the admin panel at `/admin`, the REST API at `/api`,
and the data behind them: who can log in, how logins are protected, and who
can read or change what. Written for the store owner; the code references are
for when you want to read the implementation in VS Code.

Related guides:

- **SECURITY.md** and **docs/SECURITY-HARDENING.md** (site-wide security
  PR): security headers, the per-IP rate limits in `src/proxy.ts`, upload
  rules, dependency audits and secrets.
- **docs/SECURITY-CHECKOUT.md** (checkout security PR): fake orders, Stripe
  webhooks and the unused plugin collections (carts, addresses).

## At a glance

| Protection                     | What it does                                                                          | Where                                         |
| ------------------------------ | ------------------------------------------------------------------------------------- | --------------------------------------------- |
| Password rules                 | 12+ characters; refuses common passwords, keyboard runs and your own email or name    | `src/lib/auth/passwordPolicy.ts`              |
| Account lockout                | 5 wrong passwords in a row lock the account for 15 minutes                            | `src/collections/Users.ts` (`auth`)           |
| Per-IP login limit             | 10 login/reset requests per 15 minutes per address                                    | `src/proxy.ts` (site-wide security PR)        |
| Idle sign-out                  | Signed out after 2 hours without using the admin (was 14 days)                        | `src/collections/Users.ts` (`auth`)           |
| Secure cookie                  | The login cookie is httpOnly, SameSite=Lax, and Secure on https                       | `src/lib/auth/serverSettings.ts`              |
| Allowed origins (CSRF)         | In production, the login cookie only works on requests from your own site's address   | `src/payload.config.ts` (`csrf`)              |
| First-admin screen closed live | On a production server nobody can claim an empty store through `/admin`               | `src/lib/auth/hooks.ts`                       |
| Secret check                   | A production server won't start with a missing, short or placeholder `PAYLOAD_SECRET` | `src/lib/auth/serverSettings.ts`              |
| GraphQL off                    | `/api/graphql` answers 404; one less way into the data                                | `src/payload.config.ts` (`graphQL`)           |
| Private settings and orders    | Checkout settings, orders and product drafts are admin-only through the API           | the collection and global files (section 6)   |
| Reset emails                   | One per account per 10 minutes, with a link that can't be redirected to another site  | `src/collections/Users.ts` (`forgotPassword`) |
| Emergency reset                | A command that resets an admin password and clears a lockout                          | `src/scripts/reset-admin-password.ts`         |

What changed, setting by setting:

| Setting                           | Before                     | Now                                               |
| --------------------------------- | -------------------------- | ------------------------------------------------- |
| Shortest password                 | 3 characters               | 12, plus the checks in section 1                  |
| Login lifetime                    | 14 days                    | 2 hours idle (renews while you work)              |
| Lockout                           | 5 tries / 10 min (implied) | 5 tries / 15 min (spelled out)                    |
| Cookie `Secure`                   | never                      | when `NEXT_PUBLIC_SERVER_URL` is https            |
| `csrf` allowed origins            | none (any website)         | your site's address, in production                |
| GraphQL                           | on                         | off                                               |
| Reset emails per account          | every 15 seconds           | every 10 minutes                                  |
| "Create first user" in production | open to anyone             | closed unless `ALLOW_FIRST_ADMIN_SIGNUP=true`     |
| `PAYLOAD_SECRET`                  | anything non-empty         | 32+ characters, not a placeholder (in production) |
| Checkout settings via the API     | anyone                     | admins                                            |
| Orders via the API                | admins + linked customers  | admins                                            |
| Product version history           | any logged-in user         | admins                                            |
| Hidden collections via the API    | listed for anyone          | admins only                                       |

## 1. Passwords

![The admin refusing a common password](screenshots/admin-weak-password.jpg)

Payload's own check accepts any password of 3 characters or more. The store
now uses stricter rules, following NIST SP 800-63B (US government password
guidance) and OWASP:

1. **At least 12 characters**, at most 128. Length matters far more than
   symbols.
2. **No "needs a capital and a symbol" rules.** They push people to
   "Password1!", which meets every rule and is one of the first guesses.
3. Instead, passwords that are easy to guess even when long are refused:
   - built from a very common password, also with look-alike swaps or padding
     ("P@ssw0rd2024!", "Summer2024!!!", "admin-admin-12");
   - a run along the keyboard or the alphabet ("qwertyuiop12", "123456789012");
   - only a few different characters ("aaaaaaaaaaaa", "abababababab");
   - only digits and symbols (usually a date or phone number);
   - containing your email address, the part before the @, or your name.

A passphrase of four random words ("river-lamp-cactus-42") or a password from
a password manager always passes. The reason for a refusal appears in a red
message in the admin.

**Where the rules apply:** the "Create first user" screen, adding a user,
changing a password (your Account page or a user's page), and the link in a
"forgot password" email. In code these are `beforeOperation` hooks on the
Users collection (`src/lib/auth/hooks.ts`), which see every way a password
gets set over HTTP.

**Server code is trusted:** the rules apply to every request from a browser or
API client. Our own server code (the Local API) is skipped, because the
integration tests create throwaway users with short passwords that way. The
one server-side path that creates a real login, `npm run seed` with
`SEED_ADMIN_PASSWORD`, checks the password itself and refuses to create the
admin if it's weak (the rest of the seed still runs).

**Existing passwords** aren't re-checked (the store never keeps your password,
only a one-way hash of it, so there's nothing to check). If yours is shorter
than 12 characters, change it on your Account page.

To change the rules, edit the constants and lists at the top of
`src/lib/auth/passwordPolicy.ts`; the tests in
`tests/int/admin-security.int.spec.ts` show what each rule accepts and refuses.

## 2. Logging in: lockouts and limits

- **Per account:** after 5 wrong passwords in a row, the account is locked for
  15 minutes, even if the next try is right. A successful login resets the
  count. (`maxLoginAttempts` and `lockTime` in `src/collections/Users.ts`.)
- **Per address:** the site-wide security PR's `src/proxy.ts` allows 10
  login, reset and signup requests per 15 minutes from one IP address, and
  answers "429 Too Many Requests" after that.
- **GraphQL is off** (section 5), so a single request can no longer carry many
  login attempts past the per-address limit.

The trade-off of a lockout: someone who knows your admin email can keep you
locked out by typing wrong passwords. It annoys, it doesn't get them in, and
the per-address limit slows it down.

### If you're locked out or forgot your password

1. **Locked out:** wait 15 minutes, or ask another admin to open
   **Settings → Users → your account** and press **Force Unlock**.
2. **Forgot your password, email set up:** use "Forgot password?" on the
   login screen. You can request one email per 10 minutes; the link works
   once, for 1 hour, and always points at `NEXT_PUBLIC_SERVER_URL`.
3. **Forgot your password, email not set up yet** (or you can't wait): on the
   computer that runs the store, in the project folder, run

   ```bash
   npm run payload -- run src/scripts/reset-admin-password.ts you@example.com
   ```

   It asks for the new password twice (typing is hidden), checks it against
   the rules, sets it, clears the lockout and signs that account out
   everywhere else. It needs the database and `.env`, so only someone who
   already controls the server can use it.

## 3. Sessions and the login cookie

- **2 hours idle.** A login token lasts 2 hours. While the admin is open and
  you're using it, it renews itself; an idle tab asks "Stay logged in?" before
  it runs out. So you're signed out after about 2 hours of not using the
  admin. To change it: `tokenExpiration` (in seconds) in
  `src/collections/Users.ts`.
- **Real sessions.** Each login is recorded on your user. Logging out ends it
  on the server, and changing your password ends all your other sessions.
- **The cookie** (`payload-token`) is:
  - `HttpOnly`: page scripts can't read it;
  - `SameSite=Lax`: not sent with background requests that other websites
    trigger, which blocks most cross-site request forgery (CSRF). Links from
    emails to the admin still work.
  - `Secure` whenever `NEXT_PUBLIC_SERVER_URL` starts with `https://`: never
    sent over unencrypted http. Off for `http://localhost`, where it would
    stop you logging in.

### Allowed origins (CSRF protection), production only

On a production server (`npm run build` + `npm start`), Payload accepts the
login cookie only on requests whose `Origin` is your site's address. That is a
second lock behind SameSite. The list (`trustedAdminOrigins` in
`src/lib/auth/serverSettings.ts`) is:

- the address in `NEXT_PUBLIC_SERVER_URL`;
- for a localhost address, both `http://localhost:PORT` and
  `http://127.0.0.1:PORT`;
- anything in `ADMIN_EXTRA_ORIGINS` (comma-separated).

In development (`npm run dev`) the list is empty, so the admin works on any
address and port.

**Symptom of a missing address:** on a production server you log in, and then
the admin acts as if you're logged out. Add the address you're using to
`ADMIN_EXTRA_ORIGINS` in `.env` and restart, for example:

```bash
# The www. version, and your PC's address on your home Wi-Fi (for your phone)
ADMIN_EXTRA_ORIGINS=https://www.yourstore.com,http://192.168.1.20:3000
```

## 4. The first admin on a live server

![The first-user screen refusing on a production server](screenshots/admin-first-user-blocked.jpg)

On an empty database Payload lets anyone who opens `/admin` create the first
account, and the store makes it an admin. On your own computer that's
convenient; on a live server it's a race: whoever finds `/admin` first owns
the store. So:

- **Development:** unchanged, the "Create your first user" screen works.
- **Production:** the screen refuses, with the message above. Create your
  login with the seed instead:

  ```bash
  # in .env
  SEED_ADMIN_EMAIL=you@yourstore.com
  SEED_ADMIN_PASSWORD=a-long-passphrase-of-random-words

  npm run seed
  ```

  Or set `ALLOW_FIRST_ADMIN_SIGNUP=true`, restart, sign up, then remove it and
  restart again.

Once any user exists, the screen is closed everywhere (that's Payload's own
rule), and a logged-in admin can always add users.

## 5. PAYLOAD_SECRET and GraphQL

**`PAYLOAD_SECRET`** signs every login token. A production server now refuses
to start if it's missing, shorter than 32 characters, or one of the public
placeholders (`replace-with-a-long-random-string`, `YOUR_SECRET_HERE`). In
development you get a warning instead. Make one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Changing it signs everyone out of the admin. Keep it only in `.env` (which git
ignores) and your host's settings.

**GraphQL is off.** Nothing in the store uses it: the storefront reads data on
the server, and the admin uses the REST API. Left on, it was a second, separate
way into every collection, where one request can carry hundreds of operations.
`/api/graphql` now answers 404. To turn it back on, remove
`graphQL: { disable: true }` from `src/payload.config.ts`; the same access
rules would apply to it.

## 6. Who can read and change what

Through the REST API (and so the admin panel), after this change:

| Data                              | Logged-out visitor                        | Admin      |
| --------------------------------- | ----------------------------------------- | ---------- |
| Products                          | read: published, in a visible collection  | everything |
| Collections (categories)          | read: visible ones                        | everything |
| Media (photos)                    | read                                      | everything |
| Delivery options                  | read: active ones                         | everything |
| Site settings                     | read (it's the storefront's text)         | everything |
| Checkout settings                 | nothing                                   | everything |
| Orders, Email log, Users          | nothing                                   | everything |
| Carts, addresses (unused, hidden) | nothing (checkout security PR)            | everything |
| Contact messages (info pages PR)  | nothing (the form saves them server-side) | everything |

Visitors can't create, change or delete anything through the API. Shoppers
still place orders, see their order page and send Contact messages, because
those run as server code (Local API) with their own checks, not through the
API's access rules.

Changes in this PR:

- **Checkout settings** were readable by anyone at
  `/api/globals/checkout-settings`, including the email that gets your
  new-order alerts. Now admin-only. The checkout reads them on the server.
- **Orders:** the ecommerce plugin also let a logged-in _customer_ read orders
  linked to their account. The store has guest checkout only, so that's now
  admin-only. Revisit it if customer accounts are ever added.
- **Product drafts:** Payload let any logged-in user read a product's version
  history (unpublished drafts included). Now admin-only.
- **Hidden collections** (and their products) were listed by
  `/api/categories` and `/api/products` even though the storefront hides
  them. Now visitors only see what the storefront shows.

There are no customer logins today (only an admin can create users), so the
customer-related items are safety nets for the future.
`tests/int/admin-security.int.spec.ts` includes an **access matrix** that
checks every collection and global for a visitor and a customer login. If a
new collection is added without access rules (Payload's default lets any
logged-in user do anything), that test fails.

## 7. The Contact form

The Contact form (in the info pages PR) is already well protected: the API
can't create messages (only the page's server code can), there's a hidden
honeypot field and a minimum fill time, at most 5 messages per address per 10
minutes, admin-only reading, and no personal data in server logs.

One gap: its rate limit reads the visitor's address from the first
`X-Forwarded-For` value, which a bot can fake to get a fresh limit on every
request. The site-wide security PR adds a shared helper,
`src/lib/security/clientIp.ts`, that reads it safely. Switch the Contact form
to that helper when the info pages PR is updated.

## 8. Not done yet (your call)

- **Two-factor login (2FA)** for the admin, e.g. an authenticator app code
  after the password. Payload has no built-in 2FA; it would need a plugin or
  custom code. Strongly recommended before the store takes real money.
- **Re-enter your password for sensitive changes.** Today a logged-in session
  can change the account's email or password without the current password, so
  a stolen session could take over the account. Adding this needs a custom
  admin field.
- **Breached-password check** against the Have I Been Pwned list (only the
  first 5 characters of a hash leave the server). Adds an outside service.
- **Login alerts**, e.g. an email when someone logs in from a new device.

## 9. How it's tested

- `tests/int/admin-security.int.spec.ts`: the password rules, the `.env`
  settings, real REST requests through Payload's request handler (first
  signup, password changes and resets, lockout, the cookie, GraphQL, Checkout
  settings, orders, drafts, hidden collections, the allowed-origins check) and
  the access matrix.
- `tests/e2e/admin-security.e2e.spec.ts`: in a real browser, the admin
  refusing a weak password with the reason shown; GraphQL and Checkout settings
  over HTTP. In CI these run against the production server, where the
  allowed-origins list is switched on.
