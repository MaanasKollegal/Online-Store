# Phase 1: catalog, storefront and admin

**Branch:** `feature/nextjs-payload` · **Stack:** Next.js 16.4, Payload 3.96,
React 19.2, Tailwind CSS 4, SQLite · **Status:** ready for review

Phase 1 builds the bones of the store: products and collections that can be
managed in an admin panel, and the public pages that show them. There is no
cart or payment yet (Phases 2 and 3).

This phase was first built in Django (kept on the `django-prototype` branch),
then rebuilt in Next.js + Payload so the code is in TypeScript.

## What was built

### For shoppers

| Page       | URL                | Notes                                                                                                                               |
| ---------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Home       | `/`                | Headline, collection cards, featured products (falls back to newest), About strip with a WhatsApp button                            |
| Collection | `/shop/<slug>`     | Sort by newest, price or name; 12 per page                                                                                          |
| Product    | `/products/<slug>` | Photo gallery, price (with sale price), stock status, details, "Ask on WhatsApp" with the product link pre-filled, related products |
| Search     | `/search?q=`       | Name, short description and collection name                                                                                         |
| About      | `/about`           | About text and contact details                                                                                                      |
| 404        | anything else      | Store-branded, keeps header and footer                                                                                              |

All pages work on phones (checked at iPhone 13 size) and without JavaScript,
except the photo gallery's thumbnail switching.

### For the store owner (admin at `/admin`)

- **Products**: name, slug, collection, short and full description (rich
  text), photo gallery, USD price, optional original price (shows a Sale
  badge), inventory, "featured" flag, drafts with autosave, version history,
  trash.
- **Collections**: title, tagline, description, cover photo, menu order, and a
  visibility switch that hides the whole collection.
- **Media**: uploads are resized and converted to WebP automatically; alt text
  is required; focal point for cropping.
- **Site settings**: store name, logo, accent colour, home page text and photo,
  announcement bar, About text, email, WhatsApp, Instagram.
- **Users**: the first account becomes the admin; admin and customer roles.

See [ADMIN-GUIDE.md](../ADMIN-GUIDE.md) for how to use it.

### For developers

- Sample data: `npm run seed` (3 collections, 12 products, 1 draft, generated
  placeholder photos). `npm run seed:reset` starts over.
- Tests: 47 integration tests (Vitest) and 8 browser tests (Playwright).
- Docs: README, ARCHITECTURE, ADMIN-GUIDE, CONTRIBUTING, this file.
- Tooling fixed for this project: npm instead of pnpm, ESLint flat config that
  works with ESLint 9.39, Windows-safe scripts and Sass path, VS Code
  recommendations.

## How it was checked

| Check               | Result                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` | No errors                                                                                                                   |
| `npm run lint`      | No errors or warnings                                                                                                       |
| `npm run test:int`  | 47 passed (helpers, access rules, storefront visibility)                                                                    |
| `npm run test:e2e`  | 8 passed (store pages, search, 404, admin screens)                                                                          |
| `npm run build`     | Production build succeeds                                                                                                   |
| Visibility rule     | Removing it from `queries.ts` makes 5 tests fail, so the tests guard it                                                     |
| Public API          | Logged-out `GET /api/products` returns published products only; users, carts, orders, addresses and transactions return 403 |
| Manual              | Every page viewed on desktop (1280 px) and mobile (390 px), from the production build                                       |

Checked in a Linux container. Windows-specific points (Sass path, scripts) were
handled from Payload's and Next.js's own guidance, but haven't been run on
Windows yet: the first run on the store laptop is the real test.

## Screenshots

|                                                                   |                                                                 |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| ![Home](../screenshots/store-home.jpg)                            | ![Product](../screenshots/store-product.jpg)                    |
| ![Collection](../screenshots/store-collection.jpg)                | ![Search](../screenshots/store-search.jpg)                      |
| ![Home on a phone](../screenshots/store-home-mobile.jpg)          | ![Product on a phone](../screenshots/store-product-mobile.jpg)  |
| ![Admin: products](../screenshots/admin-products.jpg)             | ![Admin: edit product](../screenshots/admin-product-edit.jpg)   |
| ![Admin: price and stock](../screenshots/admin-product-price.jpg) | ![Admin: site settings](../screenshots/admin-site-settings.jpg) |
| ![Admin: first user](../screenshots/admin-first-user.jpg)         | ![404](../screenshots/store-404.jpg)                            |

## Decisions made in this phase

- **Payload's ecommerce plugin** for products, so Phase 2's cart and Phase 3's
  Stripe adapter plug into the same data model instead of being rebuilt.
- **Prices in cents**, USD only, matching the plugin and Stripe.
- **Guest checkout by default** (planned): shoppers won't need accounts. The
  `customer` role exists for later if accounts are wanted.
- **Pages render per request**: edits show up immediately; caching can come
  later if needed.
- **No Gravatar** in the admin, to avoid sending email hashes to a third party.

## Known limitations

Listed in [ARCHITECTURE.md → Known limitations](../ARCHITECTURE.md#known-limitations-phase-1).
The main ones: no cart yet, search is substring-only, and products in hidden
collections can still be read through the REST API.

## Next: Phase 2

Cart and orders: add to cart, a cart page, delivery options editable in the
admin (local drop-off and California shipping, US addresses only), stock
checks, and an order record for each checkout, before payments in Phase 3.
