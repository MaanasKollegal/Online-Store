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

| Group     | Item              | What it's for                                                       |
| --------- | ----------------- | ------------------------------------------------------------------- |
| Catalog   | **Collections**   | Clothing, Sauces, Jewelry: the sections of the shop                 |
| Catalog   | **Media**         | Every uploaded photo                                                |
| Catalog   | **Products**      | Everything for sale                                                 |
| Content   | **Pages**         | Delivery, Returns, FAQ, Contact intro, Privacy, Terms (and any new) |
| Customers | **Messages**      | Everything sent through the Contact form                            |
| Settings  | **Users**         | Admin logins                                                        |
| Settings  | **Site settings** | Store name, logo, colours, home page, contact details, SEO          |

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

**Settings → Site settings** has four tabs:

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
- **SEO & sharing**: see [SEO and link previews](#seo-and-link-previews).

Changes show up on the next page load.

## Info pages (Delivery, Returns, FAQ, Privacy, Terms)

![Editing an info page](screenshots/admin-page-edit.jpg)

**Content → Pages**. Each page is served at its own address, e.g.
`/delivery`, and linked from the footer.

`npm run seed` (or `npm run seed:pages` on a store that already has products)
creates six **starter pages** with sample wording written for a small
California store. Everything only you can know is a **[PLACEHOLDER IN
CAPITALS]**: your city, drop-off days, prices, number of days for returns,
email address, and so on.

**Before the store goes live, rewrite each page:**

1. Open the page and replace every `[PLACEHOLDER]`. On the storefront they are
   highlighted in yellow, so they are easy to spot.
2. Read the whole text and change anything that doesn't match how you work.
   The starter text is a sensible starting point, **not legal advice**; for the
   Privacy policy and Terms, consider having someone qualified review them.
3. Untick **Contains placeholder text** (right-hand side). While it is ticked,
   shoppers see a "Draft text" notice at the top of the page.
4. Set **Last updated** to today if you changed what a policy says.
5. Click **Publish changes**. Use **Save draft** to keep unfinished edits
   private; shoppers only ever see the published version.

Fields:

- **Summary**: one or two sentences under the title. Google and link previews
  (WhatsApp, iMessage) show it too, so make it a good description.
- **Content**: the page text. Type `/` at the start of a line for headings
  and lists; select text to add a link.
- **Questions & answers** tab: optional questions shoppers click to open.
  The FAQ page uses this, but any page can have them.
- **Slug**: the address. Changing it breaks links people saved, so set it once.
  Some addresses are taken by the store itself (`about`, `shop`, `cart`,
  `checkout`, ...) and are refused with a message.
- **Show in footer**: _Help column_ (Delivery, Returns, FAQ, Contact),
  _Legal links_ (the small links at the very bottom: Privacy, Terms) or
  _Not in footer_. **Sort order** sets the order within the column.

The page with slug **`contact`** is special: its title, summary and text
appear at the top of the Contact page, above the form.

To get a starter page back after deleting it, run `npm run seed:pages`. It
only adds pages whose address doesn't exist yet and never overwrites your
text.

## Contact messages

![Contact messages in the admin](screenshots/admin-message.jpg)

The **Contact** page (`/contact`, linked in the menu and footer) has a form.
Messages are saved in **Customers → Messages**, newest first. The store does
**not send emails yet**, so check this list regularly.

- Reply from your own email app, to the address in the message.
- Then set **Status** to _Replied_ (or _Closed_), and add **Internal notes**
  if useful. The shopper's own text is read-only so it can't be changed by
  accident.
- Links like `/contact?topic=return` open the form with the topic already
  chosen.

Spam protection is built in: the form has an invisible trap field, ignores
submissions sent within 3 seconds of opening the page, and accepts at most 5
messages per visitor every 10 minutes.

## SEO and link previews

**Settings → Site settings → SEO & sharing**:

- **Store description for search engines**: one or two sentences Google may
  show under your store's name. If empty, the tagline is used.
- **Link preview image**: the picture shown when someone shares a link to your
  store (WhatsApp, iMessage, Instagram, Facebook). Landscape, ideally 1200 ×
  630 px. If empty, the home page hero photo is used, or else a generated card
  with your store name and colour:

  ![Generated link preview card](screenshots/store-share-card.jpg)

Product links show the product's first photo, its price and short description;
collection links show the collection's cover photo.

Behind the scenes the store also publishes `/sitemap.xml` (every public page,
for search engines) and `/robots.txt`, and adds structured data so Google can
show price and stock under product links. Nothing to maintain: they update
when you publish.

## Backups

Everything you enter is in two places in the project folder:

- `online-store.db`: products, collections, pages, contact messages, settings
  and users.
- `media/`: the uploaded photos.

Copy both (while the server is stopped) to back up the store.
