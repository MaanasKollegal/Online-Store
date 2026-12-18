# Checkout and payment security

How the shop protects the bag, checkout, orders, card payments and order
emails from abuse, what was reviewed in December 2026, and what to do if
someone attacks the checkout.

Site-wide protections (security headers, the request rate limit for every
form, admin login hardening, dependency checks) are covered in `SECURITY.md`
and `docs/SECURITY-HARDENING.md`. This page is only about buying things.

## At a glance

| Attack                                                        | Protection                                                                                               | Where                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Changing a price, quantity or delivery fee in the browser     | Server re-reads every price, stock level and fee from the database; a changed total is refused           | `src/lib/orders/placeOrder.ts`                                              |
| Fake orders that block stock or send spam emails              | Checkout limits per email, per network (IP) and store-wide                                               | `src/lib/orders/limits.ts`                                                  |
| Writing to the database through the plugin's unused carts API | `carts` and `addresses` are admin-only; guest carts are off                                              | `src/plugins.ts`                                                            |
| Seeing someone else's order                                   | Secret 256-bit order links; reused checkout IDs only return an order to the same email                   | `src/lib/orders/token.ts`, `placeOrder.ts`                                  |
| Faking a Stripe "payment succeeded" message                   | Signed webhooks, 5-minute replay window, the session, mode, amount and currency must all match the order | `src/app/api/stripe/webhook/route.ts`, `src/lib/payments/stripe/fulfill.ts` |
| Using the order emails to spread scam links                   | Names and addresses refuse links and control characters; every value is HTML-escaped in the emails       | `src/lib/checkout/schema.ts`, `src/lib/email/templates.ts`                  |
| Cross-site form posts (CSRF)                                  | Next.js checks the `Origin` of every Server Action; cookies are `SameSite=Lax` and `httpOnly`            | built in, `src/lib/cart/server.ts`                                          |

Every row has regression tests in `tests/int/checkout-security.int.spec.ts`
(one `describe` per finding), next to the older tests in
`tests/int/orders.int.spec.ts` and `tests/int/stripe.int.spec.ts`.

## Checkout limits

Placing an order costs an attacker nothing, but each order **takes its items
out of stock immediately** and a "pay after ordering" order also **emails a
confirmation to whatever address was typed**. Without limits, a short script
could make every product "Sold out" and use your store to email strangers.

| Limit                         | Default | What counts                                                                     |
| ----------------------------- | ------: | ------------------------------------------------------------------------------- |
| Open unpaid orders per email  |       3 | That address's orders that are not paid and not cancelled or refunded           |
| Orders per email per 24 hours |       5 | All of that address's orders, paid or not                                       |
| Orders per network per hour   |       5 | Orders from one IP address (for IPv6, one /64 network: a whole home connection) |
| Store-wide brake              |      30 | ALL orders placed in the last 24 hours that are still unpaid and open           |

What the shopper sees is a friendly message asking them to try later or
contact you. Nothing is taken from stock and no email is sent.

- **Paid orders never count** towards the "unpaid" limits, and **cancelling**
  fake orders frees the slots straight away: the counts are live database
  queries, not stored counters.
- **Pressing "Place order" twice** is never blocked: the existing order is
  returned before the limits are checked.
- **Test addresses** (`@example.com`, `.test`, ...) skip the per-email limits,
  so `npm run seed` and the automated tests work. They never receive email,
  and an attacker could invent new addresses anyway. They still count towards
  the network limit and the store-wide brake.
- **Your own computer** (`localhost`) isn't limited per network, so testing
  locally doesn't lock you out.

### If the store-wide brake trips

The server log shows `Checkout brake: 30 unpaid orders were placed in the last
24 hours…` and shoppers see "checkout is paused for a little while".

1. Open **Admin → Orders**, sort by date and look for the burst: the same
   name, odd emails, the same items.
2. Select the fake ones and set **Status → Cancelled**. Their items go back in
   stock, and checkout re-opens as soon as fewer than 30 unpaid orders remain
   from the last 24 hours.
3. If it keeps happening, the next step is a CAPTCHA (see
   [Not done yet](#not-done-yet)).

### Changing the numbers

They're in one place, `ORDER_LIMITS` at the top of
`src/lib/orders/limits.ts`. Set `storeUnpaidPerDay: null` to turn the brake
off. Nothing else depends on the values.

`CHECKOUT_LIMITS=off` in the environment turns every limit off. The
integration tests use it (`vitest.config.mts`) because they place many orders
with one address. **Never set it on the live server.**

### Where the IP address comes from

From `src/lib/security/clientIp.ts`, shared with the site-wide rate limiter.
The live store must run behind a reverse proxy (most hosts provide one), with
`TRUSTED_PROXY_COUNT` (or `CLIENT_IP_HEADER`) set to match, or a visitor
could make up their own address. See that file and `SECURITY.md`.

The per-network count is kept in the server's memory, so no IP addresses are
stored in the database or written to the logs. A restart forgets it; the
email and store-wide limits are database-backed and survive restarts.

## The plugin's unused carts and addresses

The ecommerce plugin always creates `carts` and `addresses` collections, even
though the shop keeps the bag in a cookie and copies addresses into orders.
Its defaults allowed:

- `POST /api/carts` **without logging in** (guest carts are on by default):
  anyone could fill the database with junk rows, and the cart's computed
  subtotal revealed the price of **unpublished (draft) products**;
- `POST /api/addresses` for any logged-in user.

Both collections are now admin-only for every operation, and guest carts are
off. The plugin's own cart endpoints (`/api/carts/:id/add-item`, ...) check
the same rules, so they're closed too.

## Order pages and checkout IDs

- Each order has a secret link, `/orders/<43 random characters>` (256 bits).
  A wrong link shows the normal 404 page, so the page never confirms that an
  order exists. Order pages send `Cache-Control: no-store`, are kept out of
  search engines and send no `Referer` when the customer clicks away.
- Orders and the Email log can't be read through the REST or GraphQL API
  without an admin login.
- **Fixed in this review:** each checkout page carries a random checkout ID
  so a double click returns the same order. That replay now only works for the
  **same email address**. Before, anyone who got hold of a checkout ID (a
  cached or shared copy of the page, a browser extension) could submit it
  with any email and be sent to that customer's order page, with their
  address and phone number. Now they get "An order was already placed from
  this checkout page".

## Card payments (Stripe)

Card numbers never reach this server: Stripe's hosted page collects them.
The webhook (`POST /api/stripe/webhook`) checks, in order:

1. a `Stripe-Signature` header is present (otherwise `400`, before the body is
   read);
2. the body is at most 1 MB (otherwise `413`; it's read as a stream and
   abandoned as soon as it passes the limit);
3. the HMAC signature over the exact bytes, with `STRIPE_WEBHOOKS_SIGNING_SECRET`,
   and a timestamp less than 5 minutes old, so a captured event can't be
   replayed later;
4. then, in `fulfill.ts`: the order must be a card order whose saved Checkout
   Session is the one in the event, in the same test/live mode, and Stripe must
   have charged exactly the order's total in USD. Anything else is ignored or
   left as a private note for you.

The return page (`/orders/<token>?session_id=...`) asks Stripe for the session
itself and checks it belongs to that order, so a session ID from another
purchase can't mark an order paid.

## Order emails

- Every value a person typed (names, notes, addresses, your instructions) is
  HTML-escaped in the emails, and subject lines contain no customer text, so
  there is no HTML or email-header injection. Email addresses are validated
  before use.
- **Fixed in this review:** names and address fields refuse anything that
  looks like a web address (`://`, `www.`, `something.com` and other common
  spam endings), control characters (line breaks, tabs), Unicode
  direction-override characters (used to disguise text) and `<` `>`. The
  note, which only you see, keeps links but loses control characters other
  than line breaks.

## Not done yet

Ideas that need your decision or an outside account:

- **CAPTCHA** (for example Cloudflare Turnstile, free): stops bots before the
  checkout runs at all. Needs a Cloudflare account and two keys.
- **Auto-cancel unpaid pay-after-ordering orders** after a few days, so stock
  held by customers who never pay comes back by itself.
- **Card orders without the webhook secret** are never cancelled
  automatically when the payment page expires. Set
  `STRIPE_WEBHOOKS_SIGNING_SECRET` on the live server (docs/STRIPE.md).
- **An email alert to you** when the store-wide brake trips (today it's in
  the server log).
