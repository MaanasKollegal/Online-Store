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

| Group    | Item              | What it's for                                            |
| -------- | ----------------- | -------------------------------------------------------- |
| Catalog  | **Collections**   | Clothing, Sauces, Jewelry: the sections of the shop      |
| Catalog  | **Media**         | Every uploaded photo                                     |
| Catalog  | **Products**      | Everything for sale                                      |
| Settings | **Users**         | Admin logins                                             |
| Settings | **Site settings** | Store name, logo, colours, home page and contact details |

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

## Backups

Everything you enter is in two places in the project folder:

- `online-store.db`: products, collections, settings and users.
- `media/`: the uploaded photos.

Copy both (while the server is stopped) to back up the store.
