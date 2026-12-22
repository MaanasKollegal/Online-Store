# Phase 3: card payments with Stripe (test mode)

**Branch:** `claude/phase-3-stripe` (pull request into `main`, which already
holds Phase 2) · **Builds on:** [Phase 2](PHASE-2.md) · **Status:** ready for
review. Includes two review commits by ChatGPT Codex (idempotent session
creation, race-safe session publishing, SQLite transactions for payment
updates; see ARCHITECTURE.md → Payments).

Customers can now pay by card on Stripe's hosted payment page, or keep paying
after ordering as in Phase 2. You choose which in Checkout settings. Card
payments stay hidden until you add your own Stripe **test** key to `.env`;
no keys were used to build this, and the tests run against a fake Stripe.

**Setup steps:** [docs/STRIPE.md](../STRIPE.md) (test key, turning card
payments on, the Stripe CLI for webhooks, test cards).

## What was built

### For shoppers

| Page / piece      | What's new                                                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout, Payment | "Pay by card now" and/or "Pay after ordering" (radio buttons when both). The button follows the choice: "Continue to payment · $X" or "Place order · $X" |
| Stripe's page     | Hosted by Stripe at checkout.stripe.com: one line per item, plus delivery and tax lines, totalling the order. Expires after 60 minutes                   |
| Order page        | Back from Stripe: confirms the payment and shows **Paid**. Unpaid card orders show **Pay $X now**, plus a notice if the payment was cancelled or failed  |

The order is saved, and its stock held, **before** Stripe's page opens, so
nothing is lost if the customer leaves, the card is declined or Stripe is
unreachable.

### For the store owner

- **Checkout settings → How customers can pay**: _Pay after ordering only_
  (default), _Card only (Stripe)_, or _Card or pay after ordering_. Below it, a
  status line: connected in test mode, webhook secret missing, or not set up.
- **Orders**: card orders show the Stripe Checkout session and payment ids, a
  **View in Stripe** link, and History entries by **Stripe** (paid, cancelled
  after the payment page expired, refunded).
- **Automatic updates from Stripe** (with the webhook running): paid orders are
  marked paid, unpaid card orders are cancelled and restocked when the payment
  page expires, and full refunds made in Stripe set the payment to Refunded.

See [ADMIN-GUIDE.md → Card payments](../ADMIN-GUIDE.md#card-payments).

### For developers

- Flow and design: [ARCHITECTURE.md → Payments](../ARCHITECTURE.md#payments).
- New env vars (all optional, see `.env.example`): `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOKS_SIGNING_SECRET`, `STRIPE_LIVE_MODE`.
- New script: `npm run stripe:listen` forwards the handled webhook events to
  `localhost:3000/api/stripe/webhook` through the Stripe CLI.
- New endpoint: `POST /api/stripe/webhook`.
- Dependency: `stripe` 23.4.0 (server only; API version `2026-12-16.endive`,
  pinned by the SDK).

## Updating from Phase 2

**No database reset needed.** The new columns are added in place when
`npm run dev` starts (checked on a Phase 2 database). Then:

```powershell
npm install        # adds the stripe package
npm run dev
```

Card payments stay off until you follow [STRIPE.md](../STRIPE.md). When you
turn them on, edit **Checkout settings → Pay-after-ordering instructions**:
the Phase 2 text starts "No payment is taken online yet". (Fresh seeds use new
wording; the field's default is unchanged so the upgrade stays in place.) Coming
from Phase 1, follow [PHASE-2.md → Updating from Phase 1](PHASE-2.md#updating-from-phase-1)
first.

## How it was checked

| Check                             | Result                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck`               | No errors (also checked commit by commit)                                                                                                                                                                                                                                                                                                                                |
| `npm run lint`                    | No errors or warnings                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:int`                | 142 passed. New (21 + 10 from the Codex review): key and live-mode rules, payment choices, session lines and totals, card checkout, double submit, Stripe down then "Pay now", the webhook (forged signature, not configured, paid once, wrong amount, expiry restocking, stale session, refunds), the return page, the CLI event list, duplicate deliveries and retries |
| `npm run test:e2e`                | 19 passed. New: the checkout choice and a card order when Stripe can't be reached (saved, stock held, "Pay now" retries without holding stock twice). Skipped unless the server has a Stripe key                                                                                                                                                                         |
| `npm run build`                   | Production build succeeds; the Stripe SDK is not in any browser bundle                                                                                                                                                                                                                                                                                                   |
| Upgrade from a Phase 2 DB         | Columns added in place, existing settings get "Pay after ordering only"                                                                                                                                                                                                                                                                                                  |
| Manual, from the production build | Checkout choice, order page states, admin settings and order, at desktop and phone size                                                                                                                                                                                                                                                                                  |

**Not checked against the real Stripe API**: this container can't reach
api.stripe.com, and no keys were used. The integration tests drive the real
Stripe SDK against an in-memory fake (`tests/helpers/fakeStripe.ts`) and sign
webhook events with the SDK's own test helper. The first end-to-end run with
your test key and the 4242 card is the remaining check; STRIPE.md → Try it
walks through it.

## Screenshots

|                                                                                |                                                                       |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| ![Checkout: card or pay later](../screenshots/store-checkout-card.jpg)         | ![Order page: pay now](../screenshots/store-order-pay-now.jpg)        |
| ![Order page: paid by card](../screenshots/store-order-paid-card.jpg)          | ![Checkout on a phone](../screenshots/store-checkout-card-mobile.jpg) |
| ![Admin: checkout settings](../screenshots/admin-checkout-settings-stripe.jpg) | ![Admin: card order](../screenshots/admin-order-stripe.jpg)           |

## Decisions made in this phase

- **Stripe Checkout (hosted page), not an embedded card form.** Card details
  never touch the site, Apple Pay and Google Pay come for free, and it needs
  no publishable key or Stripe JavaScript on our pages.
- **Our own Stripe code instead of the ecommerce plugin's Stripe adapter.**
  The adapter charges the cart subtotal; orders here also have a delivery fee
  (and later tax). The session is built from the order's saved snapshots and
  must add up to `order.amount`, or it isn't created.
- **Order first, then payment.** The order and stock hold exist before Stripe
  opens, so every payment belongs to an order, and an abandoned payment page
  becomes an unpaid order the owner can see (and Stripe's expiry cancels).
- **Webhook and return page both confirm**, idempotently, as Stripe
  recommends. The return page only trusts a session whose metadata names this
  order.
- **Test mode only.** Live keys are refused unless `STRIPE_LIVE_MODE=true`.
- **Stripe calls give up after 15 seconds with one retry** (the SDK default is
  80 seconds), because a customer is waiting on the redirect.
- **No new `transactions` records.** Stripe is the payment record; each order
  keeps the Checkout session id and PaymentIntent id to find it.

## Open questions for you

1. **Stripe account**: do you have one? When you add your test key (step 1 of
   STRIPE.md), I can do the first real test run with you.
2. **Which payment choices** do you want at launch: card only, or card plus
   Venmo/Zelle/cash?
3. Still open from Phase 2: **California sales tax**, **drop-off ZIP codes**,
   **pickup location**, **payment wording**.

## Known limitations

- **Refunds are made in the Stripe Dashboard**, not from the admin. A full
  refund updates the order's payment status; the order status and stock are
  left to you.
- **Partial refunds only add a private note.**
- **Without the webhook**, expired payment pages don't cancel orders and
  refunds don't show in the admin (payments are still confirmed when the
  customer returns).
- **Stripe receipts are Stripe's setting** (off in sandboxes); store emails
  come in Phase 4.
- Phase 2's limitations still apply (no order emails, SQLite without
  transactions, stale product forms can overwrite stock).

## Next: Phase 4

Polish: order confirmation emails and an accessibility pass. (Info pages,
Contact and SEO are already in their own pull request.)
