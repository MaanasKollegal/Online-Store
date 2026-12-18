# Admin guide

How to run the store day to day from the admin panel, without touching code.
Open <http://localhost:3000/admin> while `npm run dev` is running.

![Admin product list](screenshots/admin-products.jpg)

## First login

On a brand-new database the admin shows **Create your first user**. Enter your
email and a password: this account becomes the store's admin. Later logins use
the normal login screen.

Passwords need **at least 12 characters**, and common ones ("Password2024!"),
keyboard runs and passwords containing your email or name are refused, with the
reason shown in a red message. A passphrase of four random words, or a password
from a password manager, always works. On a live (production) server the
**Create your first user** screen is switched off so a stranger can't claim the
store: create your login with `npm run seed` instead. Both are explained, with
lockouts, sign-out times and what to do if you're locked out, in
[SECURITY-ADMIN.md](SECURITY-ADMIN.md).

To add another admin: **Settings → Users → Create New**, then set **Roles** to
_Admin_. Accounts with only the _Customer_ role can't open the admin.

## The menu

| Group    | Item                  | What it's for                                                                    |
| -------- | --------------------- | -------------------------------------------------------------------------------- |
| Catalog  | **Collections**       | Clothing, Sauces, Jewelry: the sections of the shop                              |
| Catalog  | **Media**             | Every uploaded photo                                                             |
| Catalog  | **Products**          | Everything for sale                                                              |
| Settings | **Users**             | Admin logins                                                                     |
| Settings | **Site settings**     | Store name, logo, colours, home page and contact details                         |
| Orders   | **Delivery options**  | Shipping, local drop-off and pickup: fees and where they go                      |
| Orders   | **Orders**            | Every order placed in the shop                                                   |
| Orders   | **Email log**         | Every order email: sent, failed, or not sent and why                             |
| Orders   | **Checkout settings** | Pause orders, card or pay-later, payment instructions, where new-order alerts go |

The dashboard (the first screen after login) starts with **Orders at a
glance**: how many orders are new, being prepared or ready, shipped, and not
paid yet. Click a tile to see those orders.

## Add a product

1. **Catalog → Products → Create New**.
2. **Title**: the name shoppers see. The **Slug** (the web address, e.g.
   `/products/linen-wrap-dress`) is filled in from the title automatically.
   Click _Unlock_ next to it only if you want a different address.
3. **Collection** (right-hand side): pick where it belongs.
4. **Details** tab:
   - **Short description**: one or two lines, shown under the name.
   - **Description**: the full details (materials, ingredients, care,
     sizing). Select text to make it bold or italic; type `/` at the start of
     a line for bullet lists and headings.
   - **Photos**: click _Add Photo_, then upload or choose an existing photo.
     The first photo is the main one; drag rows by the ⋮⋮ handle to reorder.
     Every photo needs a short **description for screen readers**, e.g.
     "Rust linen wrap dress on a hanger".
5. **Price & stock** tab:
   - **Price (USD)**: e.g. `24.00`.
   - **Original price (USD)**: optional. Fill it in to show the item as on
     sale: the store shows a _Sale_ badge and the original price crossed out.
     It must be higher than the price.
   - **Inventory**: how many you have. At 3 or fewer the store says "Only 3
     left"; at 0 it says "Sold out".
6. **Featured on home page** (right-hand side): tick to show it on the home
   page. If nothing is featured, the home page shows the newest products.
7. Click **Publish changes** to put it in the store. Until then it stays a
   private draft.

## Drafts, publishing and history

- **Drafts are never shown to shoppers**, even if someone guesses the address.
- Products **autosave** as a draft while you type. On a published product,
  shoppers keep seeing the last published version until you click
  _Publish changes_.
- The **Versions** tab on each product shows earlier saved versions; you can
  restore one.
- **To take a product down**: open it, click ⋮ (next to _Publish changes_) and
  choose _Unpublish_. _Delete_ in the same menu moves it to the **Trash**,
  where it can be restored from _Products → Trash_.

## Photos

- Use photos at least **1200 px wide**. Portrait (4:5) works best for products;
  the store crops to that shape.
- Larger photos are shrunk automatically to 2400 px, and smaller copies are
  made for fast loading. You don't need to resize anything first.
- Open a photo in **Media** and use _Edit Image_ to set its **focal point**:
  the part that must stay visible when the photo is cropped.

## Collections

**Catalog → Collections**. Each has a title, a one-line tagline (shown on the
home page card), a description (top of the collection page), a cover photo
(landscape works best) and a **Sort order** (lower numbers appear first in the
menu).

Untick **Visible** to hide a whole collection, and every product in it, from
the store without unpublishing anything. Useful for seasonal items.

## Site settings

**Settings → Site settings** has three tabs:

- **Branding**: store name, tagline, logo (a PNG with a transparent background
  works best) and the **accent colour** used for buttons and links, as
  `#RRGGBB`.
- **Home page**: the big headline and text, an optional wide photo behind them,
  and an optional **announcement** bar across the top of every page (leave it
  empty to hide it).
- **About & contact**: the About text, email, Instagram link and **WhatsApp
  number**. Enter the WhatsApp number in international format, digits only:
  `1` + area code + number, e.g. `14155550123`. Every product page then gets an
  "Ask on WhatsApp" button that opens a chat with the product's name and link
  already typed.

Changes show up on the next page load.

## Orders

![Order history](screenshots/admin-order-history.jpg)

A new order appears under **Orders → Orders** with status **New**. Card
orders arrive already **Paid** once the customer finishes on Stripe's page
(see [Card payments](#card-payments)); "pay after ordering" orders arrive
**Not paid yet**. A typical order goes:

1. For a pay-after-ordering order, **contact the customer** to arrange
   payment. Their email and phone are in the sidebar and on the _Customer &
   delivery_ tab, with the delivery address or pickup choice and any note
   they left.
2. When the money arrives, set **Payment Status** to **Paid** and **Save**.
   The paid date is recorded. (Card orders do this by themselves.)
3. Set **Status** to **Preparing** while you pack it, then **Ready for pickup /
   drop-off** or **Shipped**. For shipping, add the tracking number and link
   on the _Fulfilment_ tab; the customer's page shows a "Track your parcel"
   link.
4. Set **Completed** once it's delivered or picked up.

Every change is saved on the _History_ tab with the time and who made it.
The customer sees the status in friendlier words (New = "Received",
Preparing = "Being prepared", Completed = "Delivered").

**Emails go out by themselves** (once email is set up, see
[Order emails](#order-emails)): the customer gets one when the order is
placed or paid by card, when you mark a pay-after order **Paid**, when you set
**Ready for pickup / drop-off** or **Shipped**, and when you **cancel** it.
Add the tracking link _before_ (or in the same save as) setting **Shipped**,
so the shipping email includes it. The order's _Emails_ tab lists what was
sent.

**The customer's order page**: the sidebar's **Customer's order link** opens
it; the copy button copies it so you can text or email it. Anyone with the
link can see the order, so send it only to the customer.

**Cancelling**: set Status to **Cancelled** (or **Refunded** if you returned
their money). The items go back into stock automatically, once. If you later
change a cancelled order back, adjust the product's inventory by hand.

**What you can't change**: the items, prices and totals are locked after
checkout, because they're what the customer agreed to pay. To change an order,
cancel it and ask the customer to order again (or write the change in
_Private notes_ on the _Fulfilment_ tab).

**Stock while orders come in**: each order lowers the product's inventory. If
you have a product open in another tab, or an unpublished draft of it, saving
or publishing it can put the old number back. Reload the product before
changing its stock.

## Delivery options

![Delivery option](screenshots/admin-delivery-option-edit.jpg)

**Orders → Delivery options** lists the ways customers can receive an order.
Each has:

- **Type**: _Shipping_ and _Local drop-off_ ask for a US address; _Pickup_
  doesn't and shows your **pickup instructions** after ordering.
- **Fee**, and optionally **Free for orders over** (e.g. free shipping over
  $75) and a **Minimum order**.
- **Delivers to these states**: California by default. Empty means any US
  state.
- **Delivery area (ZIP codes)** for drop-off: list them separated by commas or
  new lines; `940*` matches every ZIP starting with 940. Empty means anywhere in
  the allowed states.
- **Active**: untick to hide an option without deleting it. **Order at
  checkout**: lower numbers are listed first.

At checkout, options that don't fit the customer's bag or address are shown
greyed out with the reason ("Only delivers to CA.").

## Checkout settings

**Orders → Checkout settings**:

- **Accepting orders**: untick to pause the shop (e.g. while travelling). The
  bag still works; the bag and checkout pages show your **paused message** and
  no order can be placed.
- **How customers can pay**: _Pay after ordering only_, _Card only (Stripe)_
  or _Card or pay after ordering_. Card payments need Stripe set up first
  (the line underneath says whether it is); until then the shop uses pay
  after ordering. See [Card payments](#card-payments).
- **Pay-after-ordering instructions**: shown at checkout and on the order page
  until the order is marked paid. Say how you'll collect payment.
- **Order emails** (a status box): whether emails are really being sent, or
  only printed on the computer running the shop. See [Order emails](#order-emails).
- **Send new-order alerts to**: where your "New order" emails go. Empty: the
  contact email from Site settings.
- **Most of one item per order**: a cap on top of stock (default 10).
- **First order number**: used only before the first order (default 1001).

## Card payments

![Checkout settings with Stripe](screenshots/admin-checkout-settings-stripe.jpg)

Customers can pay by card on Stripe's secure page. Setting it up (a Stripe
account and keys in `.env`) is a one-time technical step:
[STRIPE.md](STRIPE.md). Then choose a card option under **Checkout settings →
How customers can pay**.

What changes for you:

- **Card orders mark themselves Paid.** The order's History shows
  "Payment: Not paid yet → Paid" by **Stripe**, and the sidebar has a
  **View in Stripe** link to the payment.
- **A customer who leaves Stripe's page without paying** has an order that
  stays **New / Not paid yet**, with the items held. Their order page has a
  **Pay now** button. If they don't pay within about an hour, the order is
  **cancelled automatically** and the items go back into stock (History:
  "by Stripe").
- **Refunds** are made in the Stripe Dashboard (**Payments** → the payment →
  **Refund**). A full refund sets the order's Payment Status to **Refunded**
  by itself; then set the order's Status to **Refunded** or **Cancelled** if
  the items are coming back into stock. A partial refund adds a private note.
- **A private note from Stripe** (on the _Fulfilment_ tab) means something
  needs a look: for example a payment that didn't match the order total, or a
  payment that arrived after the order was cancelled.

While testing, Stripe is in test mode: use the test card
4242 4242 4242 4242, and no real money moves.

## Order emails

![An order's Emails tab](screenshots/admin-order-emails.jpg)

The shop emails customers about their order, and emails you about each new
order. Which email goes out when is listed in [EMAIL.md](EMAIL.md#1-which-emails-go-out-and-when).
Each kind goes to a customer only once per order, so saving an order again is
always safe.

Sending real emails needs a one-time technical step: an email account's SMTP
settings in `.env` ([EMAIL.md](EMAIL.md#2-send-real-emails-smtp)). Until then,
**Checkout settings → Order emails** says "Not set up" and emails are only
printed in the terminal.

**Did the customer get it?** Open the order → _Emails_ tab, or **Orders →
Email log** for all orders:

- **Sent**: the mail server accepted it.
- **Failed**: the mail server refused it. The _Detail_ column shows why
  (often a wrong password in `.env`). It isn't retried, so contact the
  customer yourself.
- **Not sent**: the reason is in _Detail_. Usually a test address
  (`@example.com`, used by the sample orders), or no address for your
  new-order alert.

![Email log](screenshots/admin-email-log.jpg)

## Backups

Everything you enter is in two places in the project folder:

- `online-store.db`: products, collections, orders, delivery options,
  settings and users.
- `media/`: the uploaded photos.

Copy both (while the server is stopped) to back up the store.
