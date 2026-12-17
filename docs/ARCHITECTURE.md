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

| URL                | File                       | Data                                                                                   |
| ------------------ | -------------------------- | -------------------------------------------------------------------------------------- |
| `/`                | `(frontend)/page.tsx`      | Site settings, visible collections, featured products (or newest if none are featured) |
| `/shop/[slug]`     | `shop/[slug]/page.tsx`     | One collection's products; `?sort=` and `?page=`                                       |
| `/products/[slug]` | `products/[slug]/page.tsx` | Product, plus up to 4 others from the same collection                                  |
| `/search?q=`       | `search/page.tsx`          | Search on name, short description and collection name                                  |
| `/about`           | `about/page.tsx`           | About text and contact details from Site settings                                      |
| `/contact`         | `contact/page.tsx`         | The `contact` page doc (intro), the Contact form, contact details from Site settings   |
| `/[slug]`          | `[slug]/page.tsx`          | One published info page (Delivery, Returns, FAQ, Privacy, Terms, ...)                  |
| `/og-image`        | `og-image/route.tsx`       | Generated 1200×630 link preview card (PNG) from Site settings                          |
| `/sitemap.xml`     | `app/sitemap.ts`           | Every public URL with last-modified dates and product photos                           |
| `/robots.txt`      | `app/robots.ts`            | Crawler rules and the sitemap's address                                                |

**Which route answers a one-segment URL**: fixed routes (`/about`, `/contact`,
`/search`, `/og-image`) always win; any other single segment goes to
`[slug]`, which shows the published page with that slug or the store 404;
two or more unknown segments go to the `[...unknown]` catch-all (404). Page
slugs that would clash with a fixed route (or a planned one such as `/cart`)
are refused on save: see `RESERVED_PAGE_SLUGS` in `src/lib/pages.ts`.

All of them are **React Server Components**: they run on the server, query
the database directly and send HTML. Only small interactive pieces are Client
Components (`'use client'`): the photo gallery, the sort dropdown and the
nav links' active state.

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
SiteSettings (global): store name, logo, accent colour, home page text,
                       announcement, About text, email, WhatsApp, Instagram,
                       SEO description, link preview image
Page: title, slug, _status (draft/published), summary, content (rich text),
      faqs[] (question, answer), footerColumn (help | legal | none),
      sortOrder, lastUpdated, hasPlaceholderText
ContactMessage: name, email, phone, topic, orderNumber, message,
                status (new | replied | closed), internalNotes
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

Carts, orders, addresses and transactions already exist in the database but are
**hidden from the admin menu** until their phase. They can't be switched off:
the plugin's type generator always references them, and disabling them breaks
`npm run generate:types`.

## Access control: who can see what

Rules live in `src/access/index.ts` and are attached to each collection (the
ecommerce plugin composes its own rules for carts, orders, addresses and
transactions from the same functions). Payload applies them to every **admin** and **REST/GraphQL** request.

| Collection                        | Read                                                              | Create / update / delete                                                         |
| --------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Products                          | Everyone: **published only**. Admins: all                         | Admins                                                                           |
| Collections, Media, Site settings | Everyone                                                          | Admins                                                                           |
| Pages                             | Everyone: **published only**. Admins: all                         | Admins                                                                           |
| Contact messages                  | Admins                                                            | **Nobody** via API/admin (only the Contact server action). Admins update/delete  |
| Users                             | Admins: all. A logged-in user: only themselves. Visitors: nobody  | Admins (a user may edit their own account, but never their `roles`)              |
| Carts                             | Admins, the owning customer, or a guest holding the cart's secret | Anyone may create a cart (the plugin's guest-cart default; unused until Phase 2) |
| Orders                            | Admins, or the owning customer                                    | Admins (Phase 3 creates orders after payment)                                    |
| Addresses                         | Admins, or the owning customer                                    | Logged-in users create; owners edit                                              |
| Transactions                      | Admins                                                            | Admins (the payment adapter, Phase 3)                                            |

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

## Info pages

Delivery, Returns, FAQ, Privacy, Terms (and any page the owner adds) are
documents in the `pages` collection (`src/collections/Pages.ts`), rendered by
`(frontend)/[slug]/page.tsx`. Like products, they have drafts and version
history, and the storefront only reads published versions
(`getPageBySlug` / `getPublishedPages` in `queries.ts`).

- **Footer**: `SiteFooter` is an async Server Component that loads the
  published pages itself and sorts them into the _Help_ column and the legal
  links by `footerColumn` and `sortOrder`.
- **Questions & answers**: `PageFaqs` renders the `faqs` array with native
  `<details>`/`<summary>` (no client JavaScript) and adds FAQPage structured
  data built by `src/lib/faq.ts`.
- **Placeholder text**: starter pages come from `src/seed/pages.ts` with
  `[PLACEHOLDERS]` and `hasPlaceholderText: true`. While the flag is on, the
  page shows `PlaceholderNotice` and `RichText` wraps placeholders in a yellow
  `<mark>` (a custom Lexical text converter, `src/lib/placeholders.ts`), and
  the FAQ structured data is left out so sample answers never reach search
  results.
- **Seeding**: `seedPages()` (`src/seed/seedPages.ts`) only creates pages
  whose slug doesn't exist yet, checking saved versions too, so it never
  overwrites the owner's text or resurrects a renamed page.
  `npm run seed:pages` runs it on its own.

## Contact form

```text
ContactForm.tsx ('use client', useActionState)
   └─ form action ──► contact/actions.ts ('use server')
                         reads the client IP from headers()
                         └─► submitContactMessage()   src/lib/contactMessages.ts
                               1. parseContactForm()  src/lib/contact.ts (pure)
                               2. spam traps: honeypot field + 3 s minimum
                               3. rate limit: 5 saved / IP / 10 min (rateLimit.ts)
                               4. payload.create (Local API) → contact-messages
```

- **Why the Local API**: the collection's `create` access is `() => false`, so
  `POST /api/contact-messages` and the admin's "Create new" are closed. The
  server action is the only way in, and it always runs the checks above.
- **Spam traps report success** without saving, so bots learn nothing.
- **Works without JavaScript**: the form is a real `<form>` posting to a
  server action; with JavaScript React submits it in the background. After an
  error the fields are re-created (new `key`) with the submitted values, so
  React 19's automatic form reset doesn't wipe what the shopper typed.
- **Logging** never includes the message or email address (Drizzle errors
  embed SQL parameters, so only the error type, codes and stack are logged).
- No email is sent yet; messages are read in the admin.

## SEO

All helpers live in `src/lib/seo.ts` (metadata, URLs, share images) and
`src/lib/structuredData.ts` (JSON-LD builders, pure functions).

- **`pageMetadata(settings, { title, description, path, images })`** returns
  the complete metadata for a page: title, description, absolute canonical
  URL, Open Graph and Twitter card. Next.js merges layout and page metadata
  _shallowly_, so a page that sets `openGraph` replaces the layout's entire
  object; building it whole avoids losing `siteName`/`locale` on some pages.
- **Canonical URLs**: every page sets its own (the layout deliberately does
  not, or every page would inherit the home page's). Collection pages ignore
  `?sort=` and keep `?page=N` for N > 1.
- **Link preview image**: page photo (products, collection covers) → Site
  settings "Link preview image" → home hero photo → the generated card at
  `/og-image` (`ImageResponse`, cached for an hour).
- **Structured data**: `OnlineStore` + `WebSite` on the home page, `Product`
  (price in dollars as a string, `USD`, InStock/OutOfStock) and
  `BreadcrumbList` on products, `BreadcrumbList` on collections, `FAQPage` on
  info pages with questions. `<JsonLd>` serialises with `<` escaped as
  `\u003c`, so content can never close the `<script>` tag.
- **sitemap.xml / robots.txt** are generated per request (`dynamic =
'force-dynamic'`) from the same queries as the pages, so drafts and hidden
  collections never appear. robots.txt blocks `/admin`, `/api/` and `/search`
  but allows `/api/media/file/` (product photos) through the longest-match
  rule.
- **`ALLOW_SEARCH_INDEXING=false`** (test/staging servers): robots.txt
  disallows everything and every page gets `noindex, nofollow`.
- **`NEXT_PUBLIC_SERVER_URL`** must be the real `https://` domain in
  production: every absolute URL above is built from it.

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

| Suite                                      | Tool       | Database               | What it covers                                                                |
| ------------------------------------------ | ---------- | ---------------------- | ----------------------------------------------------------------------------- |
| `tests/int/catalog.int.spec.ts`            | Vitest     | none                   | Price formatting, sort/page parsing, stock, sale, WhatsApp links, image sizes |
| `tests/int/access.int.spec.ts`             | Vitest     | `online-store.test.db` | Roles, first-user admin, draft visibility, who can edit what                  |
| `tests/int/storefront-queries.int.spec.ts` | Vitest     | `online-store.test.db` | The visibility rule, sorting, pagination, featured fallback, search           |
| `tests/int/pages.int.spec.ts`              | Vitest     | `online-store.test.db` | Slug rules, page access (drafts hidden), published-only queries, FAQ JSON-LD  |
| `tests/int/seed-pages.int.spec.ts`         | Vitest     | `online-store.test.db` | Starter page content rules; seeding is idempotent and never overwrites        |
| `tests/int/contact.int.spec.ts`            | Vitest     | `online-store.test.db` | Form validation, rate limiter, spam traps, saving, API access closed          |
| `tests/int/seo.int.spec.ts`                | Vitest     | `online-store.test.db` | Metadata, share images, JSON-LD, robots.txt, sitemap contents                 |
| `tests/e2e/*.e2e.spec.ts`                  | Playwright | your `online-store.db` | Smoke tests of the store and admin in a real browser                          |

Integration tests set `DATABASE_URL` to a separate file in `vitest.config.mts`
and delete it before each run (`tests/globalSetup.ts`), so they can never touch
the store's data. Set `TEST_DATABASE_URL=file:./online-store.test-x.db` to run
two test runs side by side; globalSetup refuses to delete any file whose name
doesn't end in `.test*.db`. The e2e tests use the dev server and your local database;
they add and remove one throwaway admin login.

## Database changes during development

In development, Payload's SQLite adapter **pushes** schema changes
automatically: add a field, save, and the table is altered when the dev server
reloads. This is convenient but can drop data when a field is renamed or
removed.

Before the store holds real data (Phase 5), the project will switch to
**migrations** (`npm run payload migrate:create`, committed to git, applied with
`npm run payload migrate`), so every schema change is reviewed and repeatable.

## Known limitations

- **The Contact form's rate limit is in memory**, per server process. Fine for
  one Node server; a multi-instance or serverless host would need a shared
  store (e.g. Redis). It resets on restart.
- **No email notifications** for new contact messages yet; check the admin.

### From Phase 1

- **Products in hidden collections are still readable through the REST API**
  (`/api/products`) if someone knows to look. The storefront never shows them,
  and drafts stay hidden everywhere. If a hidden collection ever needs to be
  secret, extend `adminOrPublishedStatus` with the collection check.
- Search uses SQL `LIKE` (substring match). Fine for hundreds of products; a
  large catalog would move to SQLite FTS or a search service.
- No cart or checkout yet: the product page shows a disabled "Add to cart"
  button and a WhatsApp link. Phase 2 adds the cart.
- Placeholder photos come from `src/seed/images.ts` (drawn shapes). Replace
  them with real photos in the admin.
