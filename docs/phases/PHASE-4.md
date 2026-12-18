# Phase 4: order emails

**Branch:** `claude/phase-4-emails` (pull request stacked on Phase 3's
`claude/phase-3-stripe`) · **Builds on:** [Phase 3](PHASE-3.md) ·
**Status:** ready for review.

Customers now get an email when their order is placed, paid, ready, shipped or
cancelled, and you get an email for each new order. Until you add an email
account's SMTP settings to `.env`, emails are only printed in the terminal, so
nothing reaches a real inbox by accident. No email credentials were used to
build this.

**Setup steps:** [docs/EMAIL.md](../EMAIL.md) (which email when, Gmail /
Resend / SendGrid settings, testing safely, the Email log).

The other half of the planned Phase 4, an **accessibility pass**, is not in
this pull request: ChatGPT Codex's `codex/storefront-polish` branch is
changing the same storefront files (home page, header, product gallery, cart
line, checkout form), and editing them in parallel would create conflicts.
It is easier to do once that branch is merged.

## What was built

### For shoppers

| Email                  | Sent when                                                                 |
| ---------------------- | ------------------------------------------------------------------------- |
| Order received         | A "pay after ordering" order is placed. Includes the payment instructions |
| Order confirmed        | A card payment goes through. Says "Paid by card"                          |
| Payment received       | The owner marks a pay-after order Paid                                    |
| Your order is ready    | Status set to Ready for pickup / drop-off (with the pickup instructions)  |
| Your order has shipped | Status set to Shipped (with the tracking link, if there is one)           |
| Order cancelled        | Status set to Cancelled, after the order was confirmed                    |

Every email has the items, totals, delivery details and a **View your order**
button to the customer's private order page, in the store's name and accent
colour, with a plain-text version for mail apps that want one.

### For the store owner

- **New-order alert** for every order (pay-after orders when placed, card
  orders once paid): customer, phone, items, address, their note, and an
  **Open in the admin** button. Replying goes straight to the customer.
- **Checkout settings**: an **Order emails** status box (sending, or only
  printed in the terminal, or a setting is missing) and **Send new-order
  alerts to** (empty: the contact email from Site settings).
- **Orders → Email log**, and an **Emails** tab on each order: every email
  with Sent / Failed / Not sent and the reason.
- Test addresses (`@example.com` and similar, used by the sample orders and
  the tests) never get emails, so re-seeding doesn't flood your inbox.

See [ADMIN-GUIDE.md → Order emails](../ADMIN-GUIDE.md#order-emails).

### For developers

- Design and flow: [ARCHITECTURE.md → Order emails](../ARCHITECTURE.md#order-emails).
- New env vars (all optional, see `.env.example`): `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_REDIRECT_TO`.
- New script: `npm run email:preview` renders every email with sample data
  into `email-previews/` (git-ignored).
- New collection `order-emails` (the Email log) and a `join` field `emails` on
  orders. New field `orderNotificationEmail` on Checkout settings.
- Dependency: `@payloadcms/email-nodemailer` 3.96.0 (same version as the other
  Payload packages; brings `nodemailer`, server only).
- One small change in Phase 3's payment code: `fulfill.ts` calls
  `notifyOrderPaid()` after the payment transaction commits, and
  `transaction.ts` gained `queuedWrite()` (see "Decisions" below).

## Updating from Phase 3

**No database reset needed.** The Email log table and the new Checkout
settings column are added in place when `npm run dev` starts (checked on a
Phase 3 database). Then:

```powershell
npm install        # adds @payloadcms/email-nodemailer
npm run dev
```

Emails print in the terminal until you follow [EMAIL.md](../EMAIL.md). Orders
placed before the update have no Email log entries; their next status change
(e.g. Shipped) still sends the matching email.

## How it was checked

| Check                     | Result                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`       | No errors                                                                                                                                                                                                                                                                                                                         |
| `npm run lint`            | No errors or warnings                                                                                                                                                                                                                                                                                                             |
| `npm run test:int`        | 164 passed (22 new in `emails.int.spec.ts`): the rules for each change, test addresses, SMTP settings, templates (escaping, tracking links only for https), real orders, quick saves, a failing mail server, a missing owner address, a card payment through the fake Stripe with the webhook delivered twice and the return page |
| `npm run test:e2e`        | 17 passed, 2 skipped (the card-payment tests need a Stripe key, as before)                                                                                                                                                                                                                                                        |
| `npm run build`           | Production build succeeds; nodemailer is in no browser bundle                                                                                                                                                                                                                                                                     |
| Upgrade from a Phase 3 DB | Table and column added in place; the dev server starts without questions                                                                                                                                                                                                                                                          |
| Manual, in the dev server | Placed an order and shipped it: the console showed the confirmation, the owner alert and the shipped email; the Email log and the order's Emails tab listed them                                                                                                                                                                  |

**Not checked against a real mail server**: no SMTP credentials were used.
The tests replace `payload.sendEmail` and check what would be sent. The first
real send with your Gmail app password (or Resend key) is the remaining check;
`EMAIL_REDIRECT_TO` lets you do it without emailing anyone else.

## Screenshots

|                                                                                |                                                                 |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| ![Customer confirmation](../screenshots/email-confirmation.jpg)                | ![New-order alert](../screenshots/email-new-order-alert.jpg)    |
| ![Shipped email](../screenshots/email-shipped.jpg)                             | ![An order's Emails tab](../screenshots/admin-order-emails.jpg) |
| ![Checkout settings: emails](../screenshots/admin-checkout-settings-email.jpg) | ![Email log](../screenshots/admin-email-log.jpg)                |

## Decisions made in this phase

- **SMTP, through Payload's own email adapter.** Works with any provider
  (Gmail to start, Resend or SendGrid for the live store) and keeps
  `payload.sendEmail()` as the single way to send. No provider-specific SDK.
- **Console until configured.** Without `SMTP_HOST`, Payload prints emails
  instead of sending them, and the admin says so.
- **Sent after the save, never blocking it.** The checkout and admin saves
  don't wait for the mail server, and a mail failure can't fail an order.
- **Each kind at most once per order, no automatic retry.** Repeats would be
  worse than a missed email that the log shows.
- **Card orders are confirmed when paid, not when placed.** An abandoned
  Stripe page sends nothing.
- **A separate Email log instead of a field on the order.** Writing a field
  back meant saving the whole order from a background task, which could undo
  a status the owner had just saved. A log entry never touches the order.
- **Log writes wait for payment transactions.** A Stripe payment transaction
  holds SQLite's write lock; a log write in the middle failed with
  `SQLITE_BUSY`. They now share the payment code's local queue
  (`queuedWrite()` in `stripe/transaction.ts`, a Codex file; the change only
  adds that function).
- **No emails to reserved test domains**, so the sample data and tests are
  safe with real SMTP settings.

## Open questions for you

1. **Which email account should send?** A Gmail app password is enough to
   try it. For the live store, a service like Resend with your own domain
   lands in inboxes more reliably.
2. **Where should new-order alerts go?** Set it in Checkout settings.
3. **Wording**: the emails use a friendly, short tone. Tell me if you want
   different subjects or text, or a logo at the top.
4. Still open from earlier phases: Stripe account, payment choices at launch,
   California sales tax, drop-off ZIP codes, pickup location.

## Known limitations

- **No automatic retry** of a failed email; the Email log shows it.
- **Emails go out from the server process that made the change.** If the
  server stops right after a save, that save's emails may not be sent (they
  aren't stored as a to-do list). Fine for a small shop; a job queue would
  fix it later.
- **Other writes can still meet a payment transaction** (e.g. an admin save
  at the same moment as a Stripe webhook) and fail with `SQLITE_BUSY`. That
  comes from Phase 3's transactions and SQLite's single writer; retrying the
  save works. Moving to Postgres before launch would remove it.
- **Only order emails.** No marketing emails, abandoned-bag reminders or
  admin password-reset emails yet (password reset uses the same SMTP settings
  once they are set).
- Earlier phases' limitations still apply.

## Next

The accessibility pass, once Codex's storefront branch is merged. Then Phase
5: running on your PC, hosting, a domain, and live keys.
