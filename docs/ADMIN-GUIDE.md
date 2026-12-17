# Admin guide

How to run the store day to day from the admin panel, without touching code.
Open <http://localhost:3000/admin> while `npm run dev` is running.

![Admin product list](screenshots/admin-products.jpg)

## First login

On a brand-new database the admin shows **Create your first user**. Enter your
email and a password: this account becomes the store's admin. Later logins use
the normal login screen.

To add another admin: **Settings → Users → Create New**, then set **Roles** to
_Admin_. Accounts with only the _Customer_ role can't open the admin.

## The menu

| Group    | Item                  | What it's for                                               |
| -------- | --------------------- | ----------------------------------------------------------- |
| Catalog  | **Collections**       | Clothing, Sauces, Jewelry: the sections of the shop         |
| Catalog  | **Media**             | Every uploaded photo                                        |
| Catalog  | **Products**          | Everything for sale                                         |
| Settings | **Users**             | Admin logins                                                |
| Settings | **Site settings**     | Store name, logo, colours, home page and contact details    |
| Orders   | **Delivery options**  | Shipping, local drop-off and pickup: fees and where they go |
| Orders   | **Orders**            | Every order placed in the shop                              |
| Orders   | **Checkout settings** | Pause orders, payment instructions, limits                  |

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

A new order appears under **Orders → Orders** with status **New** and payment
**Not paid yet**. Nothing is charged online yet, so a typical order goes:

1. **Contact the customer** to arrange payment. Their email and phone are in
   the sidebar and on the _Customer & delivery_ tab, with the delivery address
   or pickup choice and any note they left.
2. When the money arrives, set **Payment Status** to **Paid** and **Save**.
   The paid date is recorded.
3. Set **Status** to **Preparing** while you pack it, then **Ready for pickup /
   drop-off** or **Shipped**. For shipping, add the tracking number and link
   on the _Fulfilment_ tab; the customer's page shows a "Track your parcel"
   link.
4. Set **Completed** once it's delivered or picked up.

Every change is saved on the _History_ tab with the time and who made it.
The customer sees the status in friendlier words (New = "Received",
Preparing = "Being prepared", Completed = "Delivered").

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
- **Payment instructions**: shown at checkout and on the order page until the
  order is marked paid. Say how you'll collect payment.
- **Most of one item per order**: a cap on top of stock (default 10).
- **First order number**: used only before the first order (default 1001).

## Backups

Everything you enter is in two places in the project folder:

- `online-store.db`: products, collections, orders, delivery options,
  settings and users.
- `media/`: the uploaded photos.

Copy both (while the server is stopped) to back up the store.
