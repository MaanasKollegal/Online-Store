# Phase 1: Store basics

**Goal:** a browsable store with the three collections, product pages and a
no-code admin for products, photos and site text.

**Status:** done. 30 automated tests pass (`python manage.py test`).

## What you can do now

- Browse the home page, the Clothing / Sauces / Jewelry collections and every product page.
- Sort collections by newest, price or name; search all products from the header.
- See sale prices, low-stock and sold-out states.
- In the admin: add and edit products with multiple photos, change prices and stock in bulk,
  hide or feature products, edit collections and all store text, logo and brand colour.

Not yet: the **Add to cart** button is shown but disabled. The cart, checkout and
orders arrive in Phase 2; payments in Phase 3.

## Screenshots

| Home | Product page | Phone |
| --- | --- | --- |
| ![Home page](../screenshots/phase-1/home.png) | ![Product page](../screenshots/phase-1/product-linen-wrap-dress.png) | ![Home on a phone](../screenshots/phase-1/mobile-home.png) |

| Admin: product list | Admin: edit a product | Admin: site settings |
| --- | --- | --- |
| ![Product list](../screenshots/phase-1/admin-products.png) | ![Edit product](../screenshots/phase-1/admin-product-edit.png) | ![Site settings](../screenshots/phase-1/admin-site-settings.png) |

Photos in the screenshots are generated placeholders from `load_sample_data`.

## Files added in this phase

| File | Purpose |
| --- | --- |
| `config/settings.py` | All settings. Reads secrets and machine-specific values from `.env` via python-dotenv; safe defaults for local use; refuses to start in production mode without a real `SECRET_KEY`. Adds `STORE_CURRENCY`, `STORE_IMAGE_MAX_PX`, `STORE_PRODUCTS_PER_PAGE`, `STORE_LOW_STOCK_THRESHOLD`. |
| `config/urls.py` | Mounts the admin (configurable path) and the storefront; serves uploads in development; redirects `/favicon.ico`. |
| `catalog/models.py` | `SiteSettings` (singleton), `Category`, `Product`, `ProductImage`, plus the `available()` / `featured()` / `with_images()` query helpers. |
| `catalog/images.py` | `optimize_uploaded_image()`: EXIF rotate, shrink to 1600 px, re-encode JPEG (PNG if transparent). `UploadTo`: random file names per folder. |
| `catalog/signals.py` | Deletes a photo's file when its row is deleted (after the transaction commits). |
| `catalog/admin.py` | Admin screens: thumbnails, inline photo uploads, editable list columns, stock filter, bulk actions, single-page Site settings. |
| `catalog/views.py` | `HomeView`, `CategoryView`, `ProductDetailView`, `SearchView`, `AboutView`, with whitelisted sorting and pagination. |
| `catalog/urls.py` | `/`, `/shop/<slug>/`, `/product/<slug>/`, `/search/`, `/about/`. |
| `catalog/context_processors.py` | Puts `site`, `nav_categories` and `store_currency` on every page. |
| `catalog/templatetags/store_extras.py` | `|money` (currency formatting, zero-decimal aware) and `|paragraphs` (safe plain-text to `<p>`). |
| `catalog/management/commands/load_sample_data.py` | 3 collections and 12 products with generated placeholder photos; `--reset` re-creates only the samples. |
| `catalog/tests.py` | 30 tests: models, validation, image processing, filters, views, admin. |
| `templates/base.html`, `templates/404.html` | Site layout (announcement, header, search, menu, footer) and the not-found page. |
| `catalog/templates/catalog/*.html` | Home, collection, product, search, about pages and shared partials (product card, sort form, pagination). |
| `static/css/store.css` | All storefront styles: design tokens, mobile-first layout, components. Brand colour comes from Site settings. |
| `static/js/store.js` | Photo gallery thumbnails and auto-submitting sort menu (both work without JS too). |
| `static/catalog_admin/admin.css` | Narrower price/stock inputs in the admin product list. |
| `.vscode/` | Interpreter path, Django template highlighting, recommended extensions. |
| `docs/` | This file, the [admin guide](../ADMIN-GUIDE.md), the [architecture notes](../ARCHITECTURE.md) and screenshots. |

## Choices made, and how to change them

| Choice | Change it in |
| --- | --- |
| Prices in USD | `STORE_CURRENCY` in `.env` |
| Photos shrunk to 1600 px | `STORE_IMAGE_MAX_PX` in `config/settings.py` |
| 12 products per page | `STORE_PRODUCTS_PER_PAGE` in `config/settings.py` |
| "Low stock" at 3 or fewer | `STORE_LOW_STOCK_THRESHOLD` in `config/settings.py` |
| Placeholder name "Sample Store" and brown accent colour | Admin > Site settings |
| Fonts (system sans for text, a classic serif for headings) | `--font-body` / `--font-display` in `static/css/store.css` |

## How to check it yourself

1. Follow the Quick start in the [README](../../README.md).
2. Visit <http://127.0.0.1:8000/> and click through a collection and a product.
3. In the admin, add a product with a photo from your phone, then view it on the site.
4. Untick **Visible in store** on it and confirm its page now shows "not found".
5. Run `python manage.py test`.

## Next: Phase 2 (cart and orders)

- `ProductVariant`: options such as clothing size, sauce bottle size or ring size, each with its own stock.
- Session-based cart (no login needed), with a cart page and a header cart count.
- Checkout form: name, email, phone, shipping address with country, shipping rate by region.
- `orders` app: `Order` + `OrderItem` (name and price copied at purchase time), statuses
  New / Paid / Shipped / Cancelled, managed in the admin; stock decremented on payment.

Inputs needed from you for Phase 2: the countries you ship to and what shipping costs.
