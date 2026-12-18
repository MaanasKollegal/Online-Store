# Phase 2: cart, delivery options and orders

**Branch:** `claude/project-thread-neb2vr` (pull request into
`feature/nextjs-payload`) · **Builds on:** [Phase 1](PHASE-1.md) ·
**Status:** ready for review

Phase 2 lets shoppers buy: add to a bag, choose how to receive the order,
check out as a guest, and get a private order page. The owner manages orders,
delivery options and checkout settings in the admin. **No money is taken
online yet**: orders are paid "after ordering" (Venmo, Zelle, cash), and the
owner marks them paid. Card payments come in Phase 3, through a seam that is
already in place.

> The branch name comes from the tool that built it; CONTRIBUTING.md's
> convention would be `feature/cart-orders`. Rename on merge if you prefer.

## What was built

### For shoppers

| Page / piece       | URL                | Notes                                                                                                                                            |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add to bag         | `/products/<slug>` | Quantity picker (up to stock and the per-item limit), "Sold out" when out of stock, a message with a link to the bag                             |
| Bag button         | every page         | In the header, with a count badge ("Bag, 2 items" for screen readers)                                                                            |
| Bag                | `/cart`            | − / + / Remove, subtotal, notes when an item sold out or its stock dropped, empty state                                                          |
| Checkout           | `/checkout`        | Contact, delivery option (only those that fit the bag and address), US address when needed, note, payment instructions, "Place order · $X"       |
| Order confirmation | `/orders/<token>`  | Thank-you header, status and payment in the customer's words, items, totals, delivery details or pickup instructions, tracking link once shipped |

Everything works without JavaScript (plain forms posting to Server Actions);
with JavaScript the checkout updates delivery options and the total as you
type. All pages were checked at phone size.

### For the store owner (admin at `/admin`)

- **Dashboard: "Orders at a glance"**: counts of new, preparing/ready,
  shipped and unpaid orders (each opens a filtered list) and the five latest
  orders.
- **Orders**: list with number, customer, status, payment, delivery, total and
  date. Each order has tabs for _Items & totals_, _Customer & delivery_,
  _Fulfilment_ (tracking number and link, private notes) and _History_ (every
  status and payment change, with who made it). The sidebar has the status,
  payment status and the customer's private order link with a copy button.
  Prices, items and totals are locked: what the customer agreed to can't be
  edited by accident.
- **Delivery options**: shipping, local drop-off or pickup, each with a fee,
  optional free-delivery threshold, optional minimum order, allowed states
  (California by default), a ZIP code area for drop-off, pickup instructions,
  an Active switch and a display order.
- **Checkout settings**: pause orders (with a message), the payment
  instructions shoppers see, the most of one item per order, and the first
  order number.

See [ADMIN-GUIDE.md → Orders](../ADMIN-GUIDE.md#orders) for the day-to-day steps.

### For developers

- How it fits together: [ARCHITECTURE.md → Cart, checkout and orders](../ARCHITECTURE.md#cart-checkout-and-orders).
- Sample data: `npm run seed` now also adds three delivery options (California
  shipping $8, free over $75; local drop-off $5; pickup, inactive), checkout
  settings, and four sample orders in different states (#1001–#1004).
- Tests: 111 integration tests (64 new) and 17 browser tests (9 new).

## Updating from Phase 1

If your `online-store.db` only holds the Phase 1 sample data, start it fresh:

```powershell
# stop npm run dev first
Remove-Item online-store.db   # macOS/Linux/Git Bash: rm online-store.db
npm install
npm run seed
npm run dev
```

Why: Phase 2 changes tables that already existed (empty) in the Phase 1
database, such as `orders` and `addresses`. When Payload updates an existing
database in development ("push"), it first asks in the terminal whether new
columns such as `order_number` are renamed old ones, and even with the right
answers ("create column") the update then stopped with
`index addresses_customer_idx already exists` when tried on a Phase 1
database. A fresh database avoids both. Before real orders exist (Phase 5) the
project switches to migration files, so the live store never depends on push.

If you have already entered real products, don't delete the database: tell me
first and I'll write a migration that keeps them.

## How it was checked

| Check                   | Result                                                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`     | No errors                                                                                                                                                                        |
| `npm run lint`          | No errors or warnings                                                                                                                                                            |
| `npm run test:int`      | 111 passed. New: cart cookie and pricing (17), delivery rules and checkout form (21), order service on a real database (15), what an admin can and can't change on an order (11) |
| `npm run test:e2e`      | 17 passed, 7 runs in a row. New: the whole journey from product page to bag, checkout, order page and an admin status change, including stock going down                         |
| `npm run build`         | Production build succeeds                                                                                                                                                        |
| Manual, desktop + phone | Bag, checkout (with and without errors), order page, every new admin screen, from the production build                                                                           |
| Security checks         | Totals are recomputed on the server; the API can't create orders; admins can't change items or totals through the API; customers can't read orders; wrong order links are 404s   |

Checked in a Linux container, like Phase 1.

## Screenshots

|                                                                                 |                                                                              |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Add to bag](../screenshots/store-product-add-to-bag.jpg)                      | ![Bag](../screenshots/store-cart.jpg)                                        |
| ![Checkout](../screenshots/store-checkout.jpg)                                  | ![Checkout with errors](../screenshots/store-checkout-errors.jpg)            |
| ![Order page](../screenshots/store-order-confirmation.jpg)                      | ![Order page on a phone](../screenshots/store-order-confirmation-mobile.jpg) |
| ![Bag on a phone](../screenshots/store-cart-mobile.jpg)                         | ![Checkout on a phone](../screenshots/store-checkout-mobile.jpg)             |
| ![Admin: orders at a glance](../screenshots/admin-dashboard-orders.jpg)         | ![Admin: orders](../screenshots/admin-orders-list.jpg)                       |
| ![Admin: order items](../screenshots/admin-order-edit.jpg)                      | ![Admin: customer and delivery](../screenshots/admin-order-customer.jpg)     |
| ![Admin: order history](../screenshots/admin-order-history.jpg)                 | ![Admin: delivery options](../screenshots/admin-delivery-options.jpg)        |
| ![Admin: edit a delivery option](../screenshots/admin-delivery-option-edit.jpg) | ![Admin: checkout settings](../screenshots/admin-checkout-settings.jpg)      |

## Decisions made in this phase

- **The bag is a cookie, not a database row.** An httpOnly `cart` cookie holds
  product ids and quantities (`12*2.15*1`). Browsing never writes to the
  database, pages render with the right count on first paint, and it works
  without JavaScript. Prices and stock are always re-read from the database,
  so an edited cookie can't change a price. The plugin's `carts` collection
  stays unused and hidden.
- **Orders use the plugin's `orders` collection**, extended with our fields,
  so Phase 3's Stripe work and any later plugin features see the same data.
- **Only the checkout can create orders** (Payload's Local API from a Server
  Action). The REST/GraphQL API refuses, even for admins.
- **A private link instead of accounts.** Each order gets a random 43-character
  token; `/orders/<token>` is the customer's page. Guest checkout stays the
  default, as agreed.
- **Snapshots on each order line**: the name and unit price at the time of
  ordering are saved, so renaming or repricing a product later doesn't change
  past orders.
- **Stock is taken at checkout** and put back once if the order is cancelled
  or refunded.
- **Payment is a pluggable provider** (`src/lib/payments`). Phase 2 uses the
  "manual" provider: no redirect, show the instructions. Phase 3 adds a Stripe
  provider that charges `order.amount` (the plugin's Stripe adapter charges the
  cart subtotal only, without our delivery fee, so we'll use our own).
- **Sales tax is 0** behind one function (`calculateTax` in
  `src/lib/orders/placeOrder.ts`), until you decide (see Open questions).

## Open questions for you

1. **California sales tax**: do you need to collect it (and on which
   products)? The order already has a tax line; it shows only when not 0.
2. **Local drop-off area**: which ZIP codes? Until set, drop-off accepts any
   California address (the sample description says so).
3. **Pickup**: is there a pickup location? The option exists but is inactive.
4. **Payment wording**: the sample instructions mention Venmo, Zelle and cash.
   Edit them in Checkout settings, or tell me what to write.

## Known limitations

- **No order emails yet** (Phase 4). The order page tells the customer to
  bookmark it; the admin has a copy-link button to send it by text or email.
- **SQLite has no transactions in this setup**, so the checkout takes stock
  with one atomic "subtract if enough is left" update per product and gives it
  back if a later step fails. Two shoppers buying the last item at the same
  moment can't both get it.
- **An unpublished product draft or an admin form left open can put old stock
  numbers back.** Payload saves the whole product, so publishing a draft made
  before an order, or saving a product form opened before an order, writes the
  older inventory. Re-open the product before changing stock while orders are
  coming in. (Phase 4 can move stock into its own small collection to remove
  this.)
- **Re-opening a cancelled order doesn't take the stock again.** Adjust the
  product's inventory by hand if you un-cancel one.
- **Changing an order's delivery option in the admin doesn't change its fee.**
  Fees are locked with the totals.
- **Updating an existing development database is fragile** (Payload's dev
  "push"); see [Updating from Phase 1](#updating-from-phase-1). Migrations
  replace push before going live.

## Next: Phase 3

Stripe payments in test mode: a Stripe provider in `src/lib/payments`, a
webhook that marks orders paid, test cards only, and keys in `.env` (I'll ask
before using any).
