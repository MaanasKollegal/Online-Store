# Admin guide

Everything about running the store day to day happens in the admin, with no code.
Open <http://127.0.0.1:8000/admin/> and log in with the account you made with
`python manage.py createsuperuser`.

The left menu has three store sections under **Store catalog**:

| Section | Use it to |
| --- | --- |
| **Collections** | Add or rename collections (Clothing, Sauces, Jewelry), set their order and cover photo |
| **Products** | Add, edit, hide or feature products; change prices and stock |
| **Site settings** | Store name, logo, brand colour, home-page text, About text, contact details |

## Add a product

1. **Products > Add product** (top right).
2. Type the **Name**. The **Slug** (web address) fills itself in; leave it unless you want a different URL.
3. Pick the **Collection**.
4. Enter the **Price** (e.g. `24.00`) and **Stock** (how many you have).
   To show it as on sale, put the old price in **Original price**; it appears crossed out.
5. Write a **Short description** (one line) and the full **Description**. A blank line starts a new paragraph.
6. Under **Photos**, click **Choose File** and pick a photo. Add a few words in
   **Description for screen readers** (e.g. "Linen dress, front view").
   Click **Add another Photo** for more. The photo with the lowest **Sort order** is the main one.
7. Click **Save**.

Photos can come straight from your phone: they are rotated upright and shrunk
automatically, so there is no need to resize them first.

## Quick edits from the product list

In **Products**, the **Price**, **Stock**, **Visible in store** and **Featured on home page**
columns are editable right in the list. Change as many rows as you like, then click
**Save** at the bottom.

- **Filters** (right side): by collection, by stock (in stock / low stock / sold out), visible, featured.
- **Bulk actions**: tick products, choose an action from the **Action** menu (show, hide, feature,
  un-feature), then click **Go**.
- **Status** column: green In stock, orange Low stock (3 or fewer), red Sold out.

## Hide instead of delete

Untick **Visible in store** to take a product down without losing it, for example
when it is out of season. Hidden products disappear from every page and search,
and their links show "page not found". Tick it again to bring them back.

Hiding a **collection** hides all of its products too.

A collection that still has products **cannot be deleted**: move or delete its
products first. This stops a click from wiping out a whole collection by accident.

## Feature products on the home page

Tick **Featured on home page** on up to 8 products. If none are featured, the home
page shows your 8 newest products as "New arrivals" instead.

## Site settings

**Site settings** opens a single page with three sections:

- **Branding**: store name, tagline, logo (a PNG with a transparent background looks best),
  and **Accent colour**, which is the colour of buttons and links, written like `#8A4B3C`.
  Pick it from your logo with any colour picker.
- **Home page**: the big headline and text, an optional wide photo behind them, and an
  optional **Announcement** banner across the top of every page
  (e.g. "Free shipping on orders over $75"). Leave the announcement empty to hide it.
- **About & contact**: the About text, a public email, your WhatsApp number and Instagram link.
  The WhatsApp number must be digits only with the country code, e.g. `14155550123`.
  Once set, "Ask about this on WhatsApp" buttons appear on product pages.

## Sample products

The 12 sample products and 3 collections were created with
`python manage.py load_sample_data`. Delete them in the admin whenever you like,
or run `python manage.py load_sample_data --reset` to restore them. The reset only
touches the sample items, never products you added.
