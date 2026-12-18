# Architecture

How the store fits together, and why it is built this way. Written for
developers working on the code. For day-to-day use of the admin panel, see
[ADMIN-GUIDE.md](ADMIN-GUIDE.md).

## The big picture

There is **one Next.js app and one Node process**. Payload CMS is not a
separate server: it is a library that runs inside Next.js and adds:

- the **admin panel** at `/admin` (React, generated from the collection configs),
- a **REST API** at `/api/*` and a **GraphQL API** at `/api/graphql`,
- the **Local API** (`payload.find(...)`), which server code calls directly as
  functions, with no HTTP request.

```text
Browser ──► Next.js (App Router)
             ├─ app/(frontend)/*   storefront pages (React Server Components)
             │     └─ src/lib/queries.ts ──► Payload Local API ──┐
             ├─ app/(payload)/admin  admin panel ──► Payload ─────┤
             └─ app/(payload)/api    REST/GraphQL ──► Payload ────┤
                                                                  ▼
                                               SQLite file (online-store.db)
                                               + uploaded photos (media/)
```

### Two route groups, two root layouts

`src/app/(frontend)` and `src/app/(payload)` are
[route groups](https://nextjs.org/docs/app/building-your-application/routing/route-groups):
the folder names in brackets don't appear in URLs. Each has its own root
`layout.tsx` with its own `<html>`, so the storefront's CSS and the admin's
CSS never mix.

One side effect: there is no single top-level `app/not-found.tsx` for URLs that
match nothing, so `(frontend)/[...unknown]/page.tsx` catches them and calls
`notFound()` to show the store's own 404 page. Static segments (`/admin`,
`/api`, `/shop`) always take priority over this catch-all.

## Storefront pages

| URL                | File                       | Data                                                                                                 |
| ------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/`                | `(frontend)/page.tsx`      | Site settings, visible collections, featured products (or newest if none are featured)               |
| `/shop/[slug]`     | `shop/[slug]/page.tsx`     | One collection's products; `?sort=` and `?page=`                                                     |
| `/products/[slug]` | `products/[slug]/page.tsx` | Product, plus up to 4 others from the same collection                                                |
| `/search?q=`       | `search/page.tsx`          | Search on name, short description and collection name                                                |
| `/about`           | `about/page.tsx`           | About text and contact details from Site settings                                                    |
| `/cart`            | `cart/page.tsx`            | The bag (from the `cart` cookie), priced from the database                                           |
| `/checkout`        | `checkout/page.tsx`        | Bag, active delivery options, checkout settings; redirects to `/cart` if the bag is empty or changed |
| `/orders/[token]`  | `orders/[token]/page.tsx`  | One order by its private token (404 otherwise); `noindex`, no referrer                               |

All of them are **React Server Components**: they run on the server, query
the database directly and send HTML. Only small interactive pieces are Client
Components (`'use client'`): the photo gallery, the sort dropdown, the nav
links' active state, the add-to-bag form and the checkout form.

Pages are rendered **on every request** (`export const dynamic = 'force-dynamic'`
in the layout), so an edit in the admin shows up on the next page load. For a
small store this is fast enough. If needed later, pages can be cached and
re-generated when the admin saves, with `revalidatePath()` in Payload
`afterChange` hooks.

Next.js 16 passes `params` and `searchParams` to pages as **Promises**; every
page awaits them. Values from the URL are untrusted, so they go through
`parseSort()` (a whitelist) and `parsePage()` before reaching the database.

## Data model

Payload "collections" are database tables with an admin screen and an API.
"Globals" are single-row settings. Definitions live in `src/collections`,
`src/globals` and `src/plugins.ts`. TypeScript types for all of them are
generated into `src/payload-types.ts` (`npm run generate:types`).

```text
Category (admin label "Collection")      Product (from the ecommerce plugin)
  title, slug                              title, slug, _status (draft/published)
  tagline, description                     shortDescription, description (rich text)
  image ──► Media                          gallery[] ──► Media
  sortOrder, visible                       priceInUSD (cents), compareAtPriceInUSD
        ▲                                  inventory, featured
        └──────────── category ◄───────────┘

Media: uploaded images + alt text, generated sizes (thumbnail, card, large)
Users: email/password login, roles: admin | customer
OrderEmails ("Email log"): order ──► Order, kind, result, to, subject, detail
SiteSettings (global): store name, logo, accent colour, home page text,
                       announcement, About text, email, WhatsApp, Instagram
```

**Why "Category" is labelled "Collection"**: shoppers and shop owners say
"collection", but `collections` is already Payload's word for a database table,
so the code keeps `categories` as the slug to avoid confusion.

**Money is stored in cents** (integers): `$68.00` is `6800`. The ecommerce
plugin and Stripe both work this way, and integers avoid floating-point errors.
`src/lib/money.ts` formats them for display.

### The ecommerce plugin

[`@payloadcms/plugin-ecommerce`](https://payloadcms.com/docs/ecommerce/overview)
provides the `products` collection (with drafts, trash, inventory and USD
prices) and, for later phases, `carts`, `orders`, `addresses` and
`transactions`, plus a Stripe payment adapter and React cart hooks.

`src/collections/Products.ts` is an **override**: it receives the plugin's
default product collection and adds our fields (descriptions, gallery, sale
price, collection, featured) and admin layout.

Orders are used from Phase 2 (`src/collections/Orders/`, an override like
Products). Carts, addresses and transactions exist in the database but stay
**hidden from the admin menu**: the bag is a cookie (below), addresses are
stored on the order, and card payments (Phase 3) use our own Stripe code with
Stripe as the payment record, not the plugin's adapter and transactions (see
[Payments](#payments)). They can't be switched off: the plugin's type
generator always references them, and disabling them breaks
`npm run generate:types`.

## Cart, checkout and orders

```text
product page ──"Add to bag"──► addToCart()          ─┐
/cart        ──− / + / Remove─► updateCartQuantity() ─┼─► `cart` cookie "12*2.15*1"
                                removeFromCart()     ─┘   (product id * quantity, max 50 lines)
/checkout    ──"Place order"──► placeOrderAction() ──► placeOrder()  (src/lib/orders/placeOrder.ts)
             or "Continue to payment"
                                    │                      1. validate the form (zod, src/lib/checkout/schema.ts)
                                    │                      2. same checkoutId already ordered? return that order
                                    │                      3. orders paused? → message
                                    │                      4. re-price the bag from the database
                                    │                      5. delivery option allowed for this bag and address?
                                    │                      6. total = subtotal + fee + tax; equals what the
                                    │                         shopper saw? (else refresh and ask again)
                                    │                      7. take stock, product by product (atomic)
                                    │                      8. create the order (number, token, snapshots)
                                    │                      9. payment provider: manual → nothing to do
                                    │                         stripe → Checkout Session (see Payments)
                                    ▼
                        clear the cookie, redirect to /orders/<token>?placed=1
                        (card: to checkout.stripe.com instead)
```

**The bag** (`src/lib/cart/`): `cart.ts` parses and edits the cookie value
(pure functions, unit-tested), `server.ts` reads and writes the cookie
(httpOnly, SameSite=Lax, Secure in production, 30 days), `pricing.ts` prices
lines against products (pure), and `load.ts` loads those products with the
storefront visibility rule. The cookie holds ids and quantities only; prices,
names and stock come from the database on every request, and lines for
products that disappeared, sold out or dropped in stock are flagged on the bag
page. Checkout is blocked until the shopper has seen those changes.

**Delivery rules** (`src/lib/delivery.ts`, pure): `checkEligibility()` says
whether an option fits a subtotal and destination (active, minimum order,
allowed states, ZIP area such as `940*`), and `deliveryFee()` applies the
free-over threshold. The checkout form runs the same functions in the browser
for instant feedback, and `placeOrder()` runs them again on the server.

**Orders** (`src/collections/Orders/`): the plugin's fields plus order number
(from Checkout settings' first number, then highest + 1, retried if two
checkouts collide), `accessToken` (32 random bytes, base64url), `checkoutId`
(a UUID in a hidden form field: pressing "Place order" twice gives one order),
item name and unit-price snapshots, subtotal, delivery fee, tax and total in
cents, customer and delivery details, payment status and method, tracking,
private notes, a status history, and `stockReserved`. Hooks in `hooks.ts`
number new orders, append history entries (with the admin's email, "Checkout"
or "System") and put stock back once when an order moves to Cancelled or
Refunded. Statuses and their customer-facing wording live in
`src/lib/orders/status.ts`.

**Locked fields**: items, money fields, order number, history, paid date, stock
flag, payment method and the customer's note have field access
`update: () => false`. Payload checks that before the hooks run, so the hooks
can still write them, but nobody can change them through the admin or API.

**Stock without transactions**: the SQLite adapter runs without transactions
here, so step 7 is one conditional update per product
(`inventory = inventory - n WHERE inventory >= n`, through
`payload.db.updateOne` with `$inc`). If a later line or the order insert
fails, the lines already taken are given back.

**Admin pieces** (`src/components/admin/`): `OrdersOverview` (dashboard tiles
and latest orders, a Server Component using the Local API),
`CustomerLinkField` (copyable order link), `HistoryRowLabel` and
`OrderItemRowLabel` (row titles), `StripeStatusField` (is Stripe set up, in
Checkout settings) and `StripePaymentLink` (an order's payment in the Stripe
Dashboard). They are registered by path in the config; run
`npm run generate:importmap` after adding one.

## Payments

Setup for the owner: [STRIPE.md](STRIPE.md). How the code fits together:

```text
src/lib/payments/
  index.ts          getPaymentProvider(method), startPaymentFor(order): catches errors → {kind:'failed'}
  types.ts          PaymentProvider.startPayment() → none | redirect(url) | failed(message)
  manual.ts         "pay after ordering": nothing to do
  options.ts        Checkout settings' "How customers can pay" → the methods offered (card only if Stripe is ready)
  stripe/
    config.ts       reads STRIPE_* from .env; refuses live keys without STRIPE_LIVE_MODE=true (no SDK import)
    client.ts       lazy Stripe SDK client (15 s timeout, 1 retry); tests swap in a fake
    session.ts      order → Checkout Session params; lines must add up to order.amount
    index.ts        the provider: reuse the order's open session, or create one and save its id
    fulfill.ts      Stripe's answers → order changes (shared by the webhook and the return page)
src/app/api/stripe/webhook/route.ts   verifies the signature on the raw body, then fulfill.ts
src/app/(frontend)/orders/[token]/    ?session_id= confirmation, "Pay now" (actions.ts)
```

**Order first.** `placeOrder()` saves the order (unpaid, stock held) and only
then asks the provider to start payment. The checkout redirects to Stripe's
URL; if Stripe fails, the order page shows a notice and **Pay now**. The
order's `stripeCheckoutSessionId` points at its latest session: a double
submit or a second "Pay now" retrieves it and reuses it while it's open.
Only an explicit expiry allows a replacement. A lookup failure leaves the
existing session in place. A completed session goes through the same payment
checks as a webhook, even if the customer never used the return link.

Stripe create requests with the same order, previous session and parameters
share an idempotency key. The expiry is rounded down to the minute to keep
retries stable. Across that boundary, two requests may create sessions, but
only the winning session is saved and its URL returned to either shopper.
Sessions are restricted to the card methods offered at checkout.

**Exactly the order total.** `checkoutSessionParams()` builds `price_data`
lines from the order's snapshots (title and unit price of each item, then
"Delivery: <name>" and "Sales tax" when not 0) and throws `AmountMismatchError`
unless they add up to `order.amount`. Session metadata carries the order id
and number, `client_reference_id` the order id, and `expires_at` is 60
minutes out. Success and cancel URLs go back to the order's private page.

**Fulfilment** (`fulfill.ts`), each step idempotent:

| Stripe event / source                                                 | Effect on the order                                                                                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `checkout.session.completed`, `…async_payment_succeeded`, return page | Paid, if `amount_total` = `order.amount` and currency is USD (else a private note). Saves the PaymentIntent id and live flag |
| `checkout.session.expired`, `…async_payment_failed`                   | Cancelled (stock restored by the Orders hook) if still New, unpaid, card, and this is its latest session                     |
| `charge.refunded`                                                     | Full refund → payment Refunded; partial → private note                                                                       |
| anything else                                                         | Ignored (200)                                                                                                                |

The numeric order ID locates a candidate. Only a Stripe order with the same
saved session ID and test/live mode can change. For an early refund, the
charge metadata locates the order and the saved session must confirm the
PaymentIntent before the refund is applied. See [Stripe event ordering](https://docs.stripe.com/webhooks#event-ordering).

Payment writes use short SQLite transactions (`stripe/transaction.ts`).
The transaction includes the fresh order read, the status change, history
and any inventory adjustment. A failed cancellation rolls all of them back.
Each request sets the actor to Stripe. A local queue avoids competing for
SQLite's write lock on the same event loop. Network calls stay outside the
transaction. Other store writes keep the default adapter behavior, except
the order emails' log writes, which join the same queue (`queuedWrite()`,
see [Order emails](#order-emails)).

**Webhook route**: reads the raw body (`request.text()`, needed for the
signature), `stripe.webhooks.constructEvent()` with
`STRIPE_WEBHOOKS_SIGNING_SECRET`, then `handleStripeEvent()`. 400 for a bad
signature, 503 when not configured, 500 if handling throws (Stripe retries).
The route is outside Payload's `/api/[...slug]` catch-all; Next.js matches
the more specific path first. `STRIPE_WEBHOOK_EVENTS` lists the handled
events; `npm run stripe:listen` passes the same list to the Stripe CLI (a
test keeps them in step).

**Why not the plugin's Stripe adapter**: it creates a PaymentIntent for the
cart subtotal and records `transactions`; our orders add a delivery fee and
already exist before payment. Stripe is the payment record, and the order
keeps the ids to find it.

## Order emails

Setup for the owner: [EMAIL.md](EMAIL.md). The code:

```text
src/lib/email/
  config.ts         SMTP_* / EMAIL_FROM / EMAIL_REDIRECT_TO → Payload's nodemailer adapter, or none (console)
  templates.ts      renderOrderEmail(kind, ctx) → { subject, html, text }; inline styles, every value escaped
  notifications.ts  dueEmails() (pure rules), the per-order queue, sending, logging
  log.ts            the Email log's result values: sent | failed | skipped
src/collections/OrderEmails.ts         the Email log (one document per email)
src/collections/Orders/hooks.ts        sendOrderEmails: afterChange → queueOrderEmails()
src/lib/payments/stripe/fulfill.ts     after a payment transaction commits → notifyOrderPaid()
src/components/admin/EmailStatusField  "Order emails" box in Checkout settings
src/scripts/email-preview.ts           npm run email:preview
```

**Adapter.** `payload.config.ts` sets `email: emailAdapter()`. Without
`SMTP_HOST` it returns `undefined`, so Payload uses its console adapter (logs
"Email attempted without being configured" with the recipient and subject).
It doesn't call `nodemailerAdapter()` without options, because that creates an
Ethereal test account over the network on every start. `skipVerify: true`:
a wrong password must not stop the store from starting; failures surface per
email in the log.

**Which email when.** `dueEmails(previous, current, logged)` is pure and
unit-tested. Inputs: the order before the change (`null` on create), after
it, and the kinds already in the Email log for the order.

| Change                                                   | Due                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Created, manual payment, not cancelled                   | `confirmation`, `new_order`                                                    |
| Payment became Paid, Stripe order, not yet confirmed     | `confirmation` (says "paid by card"), `new_order`; `payment` logged as covered |
| Payment became Paid, otherwise                           | `payment`                                                                      |
| Status became `ready` / `shipped`                        | `ready` / `shipped`                                                            |
| Status became `cancelled`, and a confirmation was logged | `cancelled`                                                                    |

A kind that is already logged (sent, failed or skipped) is never due again,
which makes repeats impossible: a webhook delivered twice, the return page
and the webhook racing, or a second save with the same status. Customer
addresses on reserved domains (`example.com`, `.test`, …) get every due email
logged as skipped and nothing sent.

**When it runs.** The Orders `afterChange` hook calls `queueOrderEmails()`
without awaiting it: the checkout and admin saves return at once. Each order
has its own promise chain (`queues`), so two quick saves are handled in order
and the second sees what the first logged. The run re-reads the order (for
content added since, e.g. a tracking number) and the two settings globals,
sends with `payload.sendEmail()`, and logs each result. Errors are logged,
never thrown. Tests call `flushOrderEmails()` to wait for the queues.

**Not inside a transaction.** The hook skips writes made inside a database
transaction (`typeof req.transactionID` is a string or number; when Payload
has no transaction it leaves a resolved Promise there, so "truthy" is not
enough). Those are the Stripe payment writes; `fulfill.ts` calls
`notifyOrderPaid()` after `paymentTransaction()` commits, so an email never
announces a payment that was rolled back.

**Why a log collection, not a field on the order.** The first version stored
`emailsSent` on the order. Writing it back needed `payload.update()`, which
saves the whole document: when the owner saved a new status while an email
was being sent, the background save restored the old status. The adapter's
partial `updateOne` doesn't help on SQLite: it is an `INSERT … ON CONFLICT DO
UPDATE`, and SQLite checks `NOT NULL` columns on the insert part first.
Creating a separate document never touches the order. The order's **Emails**
tab is a `join` field (`on: 'order'`), so it adds no column.

**SQLite write lock.** A payment transaction takes over the adapter's
connection (libsql hands it to the transaction), and the connection the
adapter opens next has no busy timeout. A log write from the email queue
during that time failed at once with `SQLITE_BUSY`. Log writes therefore go
through `queuedWrite()` in `stripe/transaction.ts`, the same local queue that
serialises payment transactions. Sending (the slow network part) stays
outside that queue.

## Access control: who can see what

Rules live in `src/access/index.ts` and are attached to each collection (the
ecommerce plugin composes its own rules for carts, orders, addresses and
transactions from the same functions). Payload applies them to every **admin** and **REST/GraphQL** request.

Customers see their order through `/orders/<token>` only: the page loads the
order on the server by its token, and the token itself is readable by admins
only (field access).

| Collection                        | Read                                                              | Create / update / delete                                                                                              |
| --------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Products                          | Everyone: **published only**. Admins: all                         | Admins                                                                                                                |
| Collections, Media, Site settings | Everyone                                                          | Admins                                                                                                                |
| Users                             | Admins: all. A logged-in user: only themselves. Visitors: nobody  | Admins (a user may edit their own account, but never their `roles`)                                                   |
| Carts                             | Admins, the owning customer, or a guest holding the cart's secret | Anyone may create a cart (the plugin's default; unused: the bag is a cookie)                                          |
| Orders                            | Admins, or the owning customer (guest orders have none)           | Nobody creates through the API (only the checkout, via the Local API); admins update and delete, except locked fields |
| Delivery options                  | Everyone: **active only**. Admins: all                            | Admins                                                                                                                |
| Checkout settings                 | Everyone (the checkout needs them)                                | Admins                                                                                                                |
| Addresses                         | Admins, or the owning customer                                    | Logged-in users create; owners edit                                                                                   |
| Transactions                      | Admins                                                            | Admins (unused: Stripe is the payment record)                                                                         |

The first account created on an empty database automatically becomes an admin
(`ensureFirstUserIsAdmin` in `Users.ts`), so the "Create first user" screen
gives you a working admin login.

### The storefront visibility rule

**The Local API skips access control by default.** So the storefront's queries
must filter explicitly. Every product query in `src/lib/queries.ts` goes
through one function:

```ts
visibleProductsWhere(...extra) =
  _status = 'published' AND category.visible = true AND ...extra
```

`category.visible` uses dot notation, which Payload turns into a SQL JOIN on
the related collection. A product is shown only if it is published **and** its
collection is visible. Unticking "Visible" on a collection hides the whole
collection and every product in it, without unpublishing anything.

`tests/int/storefront-queries.int.spec.ts` checks this rule; removing it makes
five tests fail.

## Images

Uploads go to the `Media` collection (`src/collections/Media.ts`):

- The original is capped at 2400 px on its longest side (never enlarged).
- Payload generates WebP copies at upload time: `thumbnail` 300×300 (admin
  lists, gallery thumbnails), `card` 640×800 (product cards) and `large` 1280
  wide (product page). `mediaUrl(media, size)` picks one, falling back to the
  original.
- **Alt text is required**, labelled "Description for screen readers".
- A **focal point** can be set in the admin so cropping keeps the subject.
- Pages render images with `next/image`, which serves a size that fits the
  screen and lazy-loads below-the-fold images. `next.config.ts` only allows
  images from `/api/media/file/**`.

Files live in `media/` locally (git-ignored). For hosting, a storage adapter
(e.g. S3 or Vercel Blob) can replace the folder without code changes in pages.

## Styling

- **Tailwind CSS 4**, configured in CSS rather than a JS config file:
  `src/app/(frontend)/styles.css` defines the design tokens in `@theme`
  (colours `page`, `surface`, `ink`, `muted`, `line`, fonts, card shadow) and a
  few component classes (`.btn`, `.btn-outline`, `.container-page`, `.eyebrow`,
  `.rich-text`).
- The **accent colour comes from Site settings**: the layout sets
  `--brand-accent` on `<html>`, and `@theme inline` maps Tailwind's `accent`
  colour to it, so `bg-accent`/`text-accent` follow whatever the admin picks.
- `cn()` (`src/lib/cn.ts`) merges class names and resolves Tailwind conflicts.
- Mobile first: product grids are 2 columns on phones, 3 on tablets, 4 on
  desktops.

## Testing

| Suite                                                 | Tool       | Database               | What it covers                                                                 |
| ----------------------------------------------------- | ---------- | ---------------------- | ------------------------------------------------------------------------------ |
| `tests/int/catalog.int.spec.ts`                       | Vitest     | none                   | Price formatting, sort/page parsing, stock, sale, WhatsApp links, image sizes  |
| `tests/int/access.int.spec.ts`                        | Vitest     | `online-store.test.db` | Roles, first-user admin, draft visibility, who can edit what                   |
| `tests/int/storefront-queries.int.spec.ts`            | Vitest     | `online-store.test.db` | The visibility rule, sorting, pagination, featured fallback, search            |
| `tests/int/cart.int.spec.ts`                          | Vitest     | none                   | Cart cookie format and edits, bag pricing and stock notes                      |
| `tests/int/checkout-rules.int.spec.ts`                | Vitest     | none                   | Delivery eligibility, fees, ZIP areas, checkout form validation, US helpers    |
| `tests/int/orders.int.spec.ts`                        | Vitest     | `online-store.test.db` | `placeOrder()`: prices, numbering, idempotency, delivery rules, stock, cancel  |
| `tests/int/order-admin.int.spec.ts`                   | Vitest     | `online-store.test.db` | What admins can change on an order, locked fields, who can read orders         |
| `tests/e2e/frontend.e2e.spec.ts`, `admin.e2e.spec.ts` | Playwright | your `online-store.db` | Smoke tests of the store and admin in a real browser                           |
| `tests/int/stripe.int.spec.ts`                        | Vitest     | `online-store.test.db` | Stripe keys, sessions, card checkout, webhook, refunds (against a fake Stripe) |
| `tests/e2e/checkout.e2e.spec.ts`                      | Playwright | your `online-store.db` | Product → bag → checkout → order page → admin status change                    |
| `tests/e2e/card-payment.e2e.spec.ts`                  | Playwright | your `online-store.db` | Card choice at checkout, card order when Stripe fails (needs a Stripe key)     |
| `tests/int/emails.int.spec.ts`                        | Vitest     | `online-store.test.db` | Email rules, templates, SMTP settings, real orders, card payments, the log     |

Integration tests set `DATABASE_URL` to a separate file in `vitest.config.mts`
and delete it before each run (`tests/globalSetup.ts`), so they can never touch
the store's data. The e2e tests use the dev server and your local database;
they add and remove throwaway admin logins, two test products, a test pickup
option and the orders they place (`tests/helpers/shopData.ts`). They run one
file at a time, because SQLite allows one writer at a time, and the test
processes skip Payload's schema push (the dev server already does it).

## Database changes during development

In development, Payload's SQLite adapter **pushes** schema changes
automatically: add a field, save, and the table is altered when the dev server
reloads. This is convenient but can drop data when a field is renamed or
removed.

Before the store holds real data (Phase 5), the project will switch to
**migrations** (`npm run payload migrate:create`, committed to git, applied with
`npm run payload migrate`), so every schema change is reviewed and repeatable.

## Known limitations

Each phase lists its own: [Phase 2](phases/PHASE-2.md#known-limitations)
(stock without transactions, drafts and open forms can overwrite stock),
[Phase 3](phases/PHASE-3.md#known-limitations) (refunds in the Stripe
Dashboard) and [Phase 4](phases/PHASE-4.md#known-limitations) (no email
retry, SQLite's single writer). From Phase 1:

- **Products in hidden collections are still readable through the REST API**
  (`/api/products`) if someone knows to look. The storefront never shows them,
  and drafts stay hidden everywhere. If a hidden collection ever needs to be
  secret, extend `adminOrPublishedStatus` with the collection check.
- Search uses SQL `LIKE` (substring match). Fine for hundreds of products; a
  large catalog would move to SQLite FTS or a search service.
- Placeholder photos come from `src/seed/images.ts` (drawn shapes). Replace
  them with real photos in the admin.
