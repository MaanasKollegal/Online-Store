# Card payments with Stripe

Phase 3 lets customers pay by card through
[Stripe Checkout](https://docs.stripe.com/payments/checkout), Stripe's hosted
payment page. This guide sets it up **in test mode**: no real cards, no real
money. Going live is part of Phase 5 ([below](#going-live-later)).

Until you add a Stripe key, nothing changes: the checkout offers only "Pay
after ordering", exactly as in Phase 2.

## How it works

```text
/checkout  "Continue to payment"
   │
   ├─ 1. placeOrder(): validate, price, hold stock, save the order (unpaid)
   ├─ 2. create a Stripe Checkout Session for exactly the order total
   │      (one line per item + delivery + tax, from the order's own snapshots)
   └─ 3. redirect to checkout.stripe.com ──► customer enters their card on Stripe
                                                     │
          ┌──────────────── paid ────────────────────┤
          ▼                                          ▼
  /orders/<token>?session_id=cs_...         POST /api/stripe/webhook
  (the order page asks Stripe and           (Stripe tells the server; the
   marks the order paid)                     signature is checked first)
          └──────────── either one marks it Paid, once ┘
```

- **Card details never reach this site.** Customers type them on Stripe's
  page, so the store never handles card numbers (this also keeps PCI
  paperwork to the simplest level, SAQ A).
- **The order is saved before Stripe opens.** If the customer closes the
  page, Stripe is down, or the card is declined, the order is still there,
  unpaid, with a **Pay now** button on the customer's order page.
- **Both the webhook and the return page confirm payment**, as Stripe
  recommends: the customer may close the tab before coming back, and a
  webhook can be late. Marking paid is idempotent, so both arriving is fine.
- **The amount is checked.** An order is marked paid only if Stripe charged
  exactly the order total in USD. Anything else leaves it unpaid with a
  private note for you.
- **The payment page expires after 60 minutes.** Stripe then sends
  `checkout.session.expired`, and the unpaid order is cancelled, which puts
  its items back in stock. (This needs the webhook; see step 3.)

Code: `src/lib/payments/stripe/` (`config.ts` reads `.env`, `session.ts`
builds the session, `index.ts` is the payment provider, `fulfill.ts` handles
Stripe's answers) and `src/app/api/stripe/webhook/route.ts`.

## 1. Get a test secret key

1. Sign up or log in at <https://dashboard.stripe.com>. New accounts start in
   a **sandbox** (Stripe's test environment); older accounts may call it
   **Test mode**. Either is fine: its keys start with `sk_test_`.
2. Copy the **Secret key** (`sk_test_...`). It's on the Dashboard home page and
   under **Developers → API keys**.
3. Add it to your `.env` (never to a file that is committed; `.env` is in
   `.gitignore`):

   ```dotenv
   STRIPE_SECRET_KEY=sk_test_...
   ```

4. Restart `npm run dev` (`.env` is read when the server starts).

Restricted keys (`rk_test_...`) also work; give them write access to
**Checkout Sessions**. Live keys (`sk_live_...`) are **refused** unless
`STRIPE_LIVE_MODE=true` is also set, so pasting the wrong key can't charge
anyone.

No publishable key (`pk_...`) is needed: the browser never talks to Stripe
from this site.

## 2. Turn card payments on

In the admin: **Orders → Checkout settings → How customers can pay**:

| Choice                     | What customers see                                            |
| -------------------------- | ------------------------------------------------------------- |
| Pay after ordering only    | Phase 2 behaviour (the default)                               |
| Card only (Stripe)         | "Pay by card now"; the button says "Continue to payment · $X" |
| Card or pay after ordering | Both, card first; the customer chooses                        |

The line under it shows whether Stripe is connected, in which mode, and
whether the webhook secret is missing. If you offer both, reread
**Pay-after-ordering instructions** too: a store set up in Phase 2 still says
"No payment is taken online yet", which no longer fits next to a card option. If the key is missing or invalid, the
checkout quietly falls back to "Pay after ordering".

![Checkout settings with Stripe connected](screenshots/admin-checkout-settings-stripe.jpg)

## 3. Receive webhooks on your PC

Stripe can't reach `localhost`, so in development the
[Stripe CLI](https://docs.stripe.com/stripe-cli) forwards events to it.

1. Install the CLI once (any one of these, in PowerShell):

   ```powershell
   winget install Stripe.StripeCLI              # Windows 10/11
   irm https://cli.stripe.com/install.ps1 | iex # Stripe's script (auto-updates)
   npm install -g @stripe/cli                   # via npm
   ```

   Then open a new terminal and check with `stripe --version`.

2. Log in: `stripe login`, and confirm the pairing code in the browser. (For
   CLI versions after 1.50, an account admin must first allow it under
   **Settings → Team and security → MCP and CLI access** in the Dashboard.)

3. With `npm run dev` running, start the forwarder in a **second terminal**:

   ```powershell
   npm run stripe:listen
   ```

   It prints `Ready! Your webhook signing secret is whsec_...`. The script
   forwards exactly the events the store handles to
   `localhost:3000/api/stripe/webhook`.

4. Put that secret in `.env` and restart `npm run dev`:

   ```dotenv
   STRIPE_WEBHOOKS_SIGNING_SECRET=whsec_...
   ```

   The secret stays the same each time you run `stripe listen`, so this is
   once per PC.

Keep both terminals open while testing. Each event shows up in the
`stripe listen` window with the response code (`200` is good).

Without the webhook, card payments still work when the customer comes back to
the order page, but unpaid orders are not cancelled when the payment page
expires, and refunds made in Stripe don't show up in the admin.

## 4. Try it

1. Add something to the bag, go to checkout and choose **Pay by card now**.
2. Press **Continue to payment**. Stripe's page opens.
3. Pay with the test card **4242 4242 4242 4242**, any future expiry date, any
   3-digit CVC and any ZIP code.
4. Stripe sends you back to the order page, which says **Paid**.
5. In the admin, the order shows **Payment Status: Paid**, the **Stripe
   Checkout session** and **Stripe payment** ids, a **View in Stripe (test
   mode)** link, and a History entry "Payment: Not paid yet → Paid" by
   **Stripe**.

Other test cards ([full list](https://docs.stripe.com/testing#cards)):

| Card                  | What happens                                                    |
| --------------------- | --------------------------------------------------------------- |
| `4000 0000 0000 0002` | Declined. The customer stays on Stripe's page and can try again |
| `4000 0025 0000 3155` | Asks for 3D Secure authentication first                         |

More things to try:

- **Leave without paying**: press the back arrow on Stripe's page. The order
  page says the payment wasn't completed and shows **Pay $X now**, which
  reopens the same payment page.
- **Expiry** without waiting an hour: copy the order's **Stripe Checkout
  session** id from the admin and run `stripe checkout sessions expire cs_test_...`.
  The webhook cancels the order and puts the items back in stock.
- **Refunds**: in the Stripe Dashboard open **Payments**, pick the payment and
  **Refund**. A full refund sets the order's Payment Status to **Refunded**; a
  partial one adds a private note. The order's own status (and so its stock)
  is left to you: set it to **Refunded** or **Cancelled** if the items are
  coming back.

## What happens when…

| Situation                                                 | Result                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The customer double-clicks, or presses Pay now twice      | One order, one payment page (the open session is reused)                                            |
| Stripe can't be reached when the order is placed          | The order is saved; the order page says so and offers **Pay now** (gives up after about 30 seconds) |
| The customer pays but never returns to the site           | The webhook marks the order paid                                                                    |
| The webhook isn't running                                 | The return link or **Pay now** can confirm a completed payment                                      |
| Stripe can't look up the original payment page            | The order keeps its original payment page. Try **Pay now** again later                              |
| A refund arrives before payment confirmation              | The store checks the payment against the saved session before applying the refund                   |
| The payment page expires (60 minutes)                     | The webhook cancels the unpaid order and restocks it, unless you already changed its status         |
| A payment arrives for an order that was already cancelled | Marked paid but left cancelled, with a private note to refund or re-open it                         |
| Stripe charged a different amount than the order total    | Not marked paid; a private note asks you to check it in Stripe                                      |
| Someone posts a fake event to `/api/stripe/webhook`       | Rejected (400): the signature doesn't match your webhook secret                                     |

## Receipts

Stripe can email customers a receipt for each card payment: turn on
**Successful payments** under the Dashboard's customer email settings. Stripe
doesn't send these emails from a sandbox. Order confirmation emails from the
store itself are planned for Phase 4.

## Webhook security

The webhook only acts on events Stripe signed with your
`STRIPE_WEBHOOKS_SIGNING_SECRET`, sent less than 5 minutes ago, for a card
order whose saved payment page matches, in the same test/live mode, and for
exactly the order's total in USD. Requests without a `Stripe-Signature`
header get `400` before their body is read, and bodies over 1 MB get `413`.
Details: [SECURITY-CHECKOUT.md](SECURITY-CHECKOUT.md#card-payments-stripe).

## Going live (later)

Not part of Phase 3. When the store is online (Phase 5):

1. Activate your Stripe account (business and bank details) and switch the
   Dashboard out of the sandbox.
2. Add a webhook endpoint in the Dashboard: URL
   `https://<your-domain>/api/stripe/webhook`, events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`,
   `charge.refunded`. Copy its own signing secret.
3. On the server, set `STRIPE_SECRET_KEY=sk_live_...`, that endpoint's
   `STRIPE_WEBHOOKS_SIGNING_SECRET`, and `STRIPE_LIVE_MODE=true`.
4. Place one real order with your own card and refund it.

## Troubleshooting

- **No card option at checkout**: check the line under **How customers can
  pay**. "Not set up" means `STRIPE_SECRET_KEY` is missing (or the server
  wasn't restarted after editing `.env`); "doesn't look like a Stripe secret
  key" usually means a publishable key (`pk_...`) was pasted.
- **`stripe listen` shows `400` for each event**: the secret in `.env`
  doesn't match the one `stripe listen` printed, or `npm run dev` wasn't
  restarted after changing it.
- **`503`**: `STRIPE_WEBHOOKS_SIGNING_SECRET` isn't set.
- **"Couldn't open the card payment page"** on the order page: the server
  couldn't reach Stripe or Stripe rejected the key. The terminal running
  `npm run dev` logs the reason ("Could not start payment for order #...").
- **`stripe listen` says `--events` is required**: use `npm run stripe:listen`,
  which passes them.
