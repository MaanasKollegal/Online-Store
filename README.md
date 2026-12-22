# Online Store

<!-- CI status of the main branch. Details: docs/CI.md -->

[![CI](https://github.com/MaanasKollegal/Online-Store/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MaanasKollegal/Online-Store/actions/workflows/ci.yml?query=branch%3Amain)

A small online store for clothing, sauces and jewelry, built with
**Next.js 16** (App Router, React 19, TypeScript) and **Payload CMS 3** (admin
panel, database and API in the same app), with **Tailwind CSS 4** for styling
and **SQLite** for local data.

The store is built in phases, and each phase stops for review:

| Phase | What it adds                                                            | Status          |
| ----- | ----------------------------------------------------------------------- | --------------- |
| 1     | Catalog: collections, products, photos, storefront pages, admin panel   | Done            |
| 2     | Cart, delivery options (local drop-off and California shipping), orders | In review       |
| 3     | Stripe card payments in test mode                                       | **This branch** |
| 4     | Polish: policy pages, emails, SEO, accessibility pass                   |                 |
| 5     | Run on the store laptop, then hosting and a domain                      |                 |

The earlier Django prototype is kept on the `django-prototype` branch.

![Home page](docs/screenshots/store-home.jpg)

---

## Quick start (Windows, macOS or Linux)

### 1. Install the tools (once)

- **Node.js 24 LTS** (or 22 LTS) from <https://nodejs.org>. Check with `node -v`.
  `package.json` → `engines` lists the exact versions Payload supports.
- **Git** from <https://git-scm.com>.
- **VS Code**. When you open the folder it suggests the recommended extensions
  (ESLint, Prettier, Tailwind CSS, Vitest, Playwright). Install them.

npm comes with Node. This project uses **npm only** (no pnpm or yarn), and
`package-lock.json` pins every dependency version.

### 2. Get the code and install dependencies

```powershell
git clone https://github.com/MaanasKollegal/Online-Store.git
cd Online-Store
npm install
```

### 3. Create your `.env`

`.env` holds secrets and is never committed. Start from the example:

```powershell
# PowerShell
Copy-Item .env.example .env
# macOS / Linux / Git Bash
cp .env.example .env
```

Then set `PAYLOAD_SECRET` in `.env` to a long random string. This prints one:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Every variable is explained in [`.env.example`](.env.example). The Stripe ones
are optional: without them the shop takes orders to be paid after ordering.
To try card payments, see [docs/STRIPE.md](docs/STRIPE.md).

### 4. Add sample products (optional) and start the site

```powershell
npm run seed     # 3 collections, 12 products, 1 draft, placeholder photos
npm run dev
```

- Store: <http://localhost:3000>
- Admin: <http://localhost:3000/admin>. The first time, it asks you to create
  the first account, which becomes the admin.

The database is the file `online-store.db` and uploaded photos go in `media/`.
Both are git-ignored. Back them up if they hold real products.

To start over with fresh sample data: stop the dev server, then
`npm run seed:reset` (this **deletes** every product, collection and photo).

---

## Scripts

| Command                       | What it does                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`                 | Dev server with hot reload on port 3000. Creates or updates database tables automatically. |
| `npm run devsafe`             | Same, after deleting the `.next` cache (use if the dev server acts strangely).             |
| `npm run build` / `npm start` | Production build, then serve it.                                                           |
| `npm run seed`                | Add sample data to an empty store.                                                         |
| `npm run seed:reset`          | Delete the catalog and re-add sample data.                                                 |
| `npm run typecheck`           | TypeScript check (`tsc --noEmit`).                                                         |
| `npm run lint`                | ESLint (Next.js rules + TypeScript).                                                       |
| `npm run format`              | Format every file with Prettier.                                                           |
| `npm run format:check`        | Check formatting without changing files (what CI runs).                                    |
| `npm run test:int`            | Integration tests with Vitest, on a separate test database.                                |
| `npm run test:e2e`            | Browser tests with Playwright (starts the dev server if needed).                           |
| `npm test`                    | Both test suites.                                                                          |
| `npm run generate:types`      | Regenerate `src/payload-types.ts` after changing a collection or field.                    |
| `npm run generate:importmap`  | Regenerate the admin's import map after adding custom admin components.                    |
| `npm run stripe:listen`       | Forward Stripe test webhooks to the dev server (needs the Stripe CLI; see docs/STRIPE.md). |

The first time you run the e2e tests, install the browser with
`npx playwright install chromium`.

---

## Continuous integration

GitHub Actions checks every push to `main` / `feature/**` and every pull
request, on **Linux and Windows** with **Node 22, 24 and 26**: formatting,
lint, typecheck, Vitest, the seed script, a production build, and Playwright
against that build. CodeQL scans the code for security problems, pull request
titles must be Conventional Commits, and Dependabot opens weekly dependency
update PRs.

Results show on each pull request and on the
[Actions tab](https://github.com/MaanasKollegal/Online-Store/actions). How it
works, how to read a failure and how to reproduce it locally:
[docs/CI.md](docs/CI.md).

---

## Project layout

```text
src/
  app/
    (frontend)/            Storefront (your code): layout, pages, styles.css
      page.tsx             /                home
      shop/[slug]/         /shop/sauces     one collection
      products/[slug]/     /products/...    product page
      search/              /search?q=       search results
      about/               /about
      cart/                /cart            the bag, and its Server Actions (actions.ts)
      checkout/            /checkout        checkout form and placeOrderAction
      orders/[token]/      /orders/...      a customer's private order page
      not-found.tsx        404 page
    (payload)/             Admin panel and REST/GraphQL API (generated by Payload; rarely edited)
    api/stripe/webhook/    POST /api/stripe/webhook: payment updates from Stripe
  collections/             Database tables: Categories, Media, Users, DeliveryMethods,
                           Products and Orders/ (overrides of the ecommerce plugin's)
  globals/                 SiteSettings (store name, logo, contact) and CheckoutSettings
  access/                  Who may read or change what
  plugins.ts               Ecommerce plugin setup (products, carts, orders, ...)
  payload.config.ts        Payload's main config: database, collections, admin
  lib/                     Storefront helpers: queries.ts (all DB reads), money, images, ...
    cart/                  The bag cookie and pricing
    checkout/              Checkout form validation
    orders/                placeOrder(), statuses, order tokens
    payments/              Payment providers: manual (pay after ordering) and stripe/
    delivery.ts, us.ts     Delivery rules, US states/ZIP/phone helpers
  components/              React components for the storefront (cart/, checkout/)
    admin/                 Custom admin pieces: orders overview, order link, row labels
  seed/                    Sample data script
  payload-types.ts         Generated TypeScript types (don't edit by hand)
tests/
  int/                     Vitest integration tests
  e2e/                     Playwright browser tests
docs/
  ARCHITECTURE.md          How it fits together, and why
  CI.md                    GitHub Actions, Dependabot, branch protection
  ADMIN-GUIDE.md           Day-to-day use of the admin panel (no code)
  phases/PHASE-N.md        What each phase delivered and how it was checked
.github/
  workflows/ci.yml         CI: format, lint, types, tests, build (Linux + Windows)
  workflows/pr-title.yml   Checks PR titles follow Conventional Commits
  workflows/codeql.yml     Security scan of the source code (CodeQL)
  dependabot.yml           Weekly dependency update PRs
  pull_request_template.md Pre-filled PR description
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): request flow, data model,
  access rules, images, styling, testing, and known limitations.
- [docs/ADMIN-GUIDE.md](docs/ADMIN-GUIDE.md): adding products and photos,
  drafts, sales, collections, site settings, orders, delivery options.
- [CONTRIBUTING.md](CONTRIBUTING.md): branches, commit messages, pull requests
  and the checks to run before pushing.
- [docs/CI.md](docs/CI.md): what GitHub Actions checks, reading results,
  reproducing failures, Dependabot, and branch protection settings.
- [docs/phases/PHASE-1.md](docs/phases/PHASE-1.md): Phase 1 summary.
- [docs/phases/PHASE-2.md](docs/phases/PHASE-2.md): Phase 2 summary (cart,
  delivery, orders), open questions and known limitations.
- [docs/STRIPE.md](docs/STRIPE.md): setting up card payments (test keys, the
  Stripe CLI for webhooks, test cards, going live later).
- [docs/phases/PHASE-3.md](docs/phases/PHASE-3.md): Phase 3 summary (card
  payments), how it was checked, open questions.

## Troubleshooting

- **"SQLITE_BUSY" when seeding**: stop `npm run dev` first; only one process
  should write to the database file at a time. (Each process now waits up to
  5 seconds for the other, so this should be rare.)
- **The dev server asks "create column or rename column?" after pulling
  changes**, or errors with "index ... already exists": Payload is updating an
  existing database and can't do it cleanly. If it only holds sample data,
  stop the server, delete `online-store.db` and run `npm run seed`. If it holds
  real products, keep it and ask for a migration. See
  [PHASE-2.md → Updating from Phase 1](docs/phases/PHASE-2.md#updating-from-phase-1).
- **Admin looks unstyled or the dev server errors after pulling changes**: run
  `npm install`, then `npm run devsafe`.
- **TypeScript errors after changing a collection**: run `npm run generate:types`.
- **Port 3000 is in use**: `npx next dev -p 3001` (and set `NEXT_PUBLIC_SERVER_URL`
  in `.env` to match).
