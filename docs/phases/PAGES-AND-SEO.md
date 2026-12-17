# Info pages, Contact form and SEO

**Branch:** `claude/project-thread-petox9` → pull request into
`feature/nextjs-payload` · **Status:** ready for review

Part of Phase 4 ("polish"), built early because it doesn't touch the cart or
orders (Phase 2 is being built in parallel). It adds the pages every shop
needs before it can take orders (Delivery, Returns, FAQ, Privacy, Terms,
Contact), a contact form whose messages land in the admin, and everything
search engines and link previews read.

## What was built

### For shoppers

| Page                | URL         | Notes                                                                                                |
| ------------------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| Delivery & pickup   | `/delivery` | Starter text: local drop-off, pickup, California shipping, sauces in hot weather, lost parcels + Q&A |
| Returns & exchanges | `/returns`  | Clothing (unworn, with tags), sauces (only if damaged or wrong), earrings final sale, refunds        |
| FAQ                 | `/faq`      | 12 questions as an accordion (works without JavaScript)                                              |
| Contact             | `/contact`  | Intro text, the form, email / WhatsApp / Instagram, links to the pages above                         |
| Privacy policy      | `/privacy`  | Plain-English policy covering what California's online privacy law (CalOPPA) expects                 |
| Terms of service    | `/terms`    | Orders, prices in USD, California-only delivery, food and jewelry notes, governing law California    |
| Any new page        | `/<slug>`   | The owner can add pages in the admin; they appear in the footer automatically                        |
| Footer              | every page  | Shop / Help / Contact columns, legal links in the bottom bar                                         |
| Main menu           | every page  | New "Contact" link                                                                                   |

![Delivery page](../screenshots/store-delivery.jpg)

The starter pages contain **[PLACEHOLDERS]** for everything only the owner
knows (city, days, prices, number of days, email, carrier). While a page's
"Contains placeholder text" box is ticked, shoppers see a **Draft text**
notice and the placeholders are highlighted, so sample policies can't pass as
real ones if the store goes live first.

| FAQ                                       | Contact                                           |
| ----------------------------------------- | ------------------------------------------------- |
| ![FAQ page](../screenshots/store-faq.jpg) | ![Contact page](../screenshots/store-contact.jpg) |

**Contact form**: name, email, optional phone, topic, optional order number,
message. Errors appear next to each field and in a summary at the top (which
receives focus); what the shopper typed is kept. After sending, a thank-you
panel replaces the form.

| Errors                                                  | Sent                                                   |
| ------------------------------------------------------- | ------------------------------------------------------ |
| ![Form errors](../screenshots/store-contact-errors.jpg) | ![Message sent](../screenshots/store-contact-sent.jpg) |

### For the store owner (admin)

- **Content → Pages**: title, summary (also the Google description), rich
  text, optional questions & answers, footer placement and order, "last
  updated" date, the placeholder flag. Drafts and version history like
  products. ![Pages list](../screenshots/admin-pages.jpg)
- **Customers → Messages**: every contact message, newest first, with a
  status (New / Replied / Closed) and private notes. The shopper's text is
  read-only. ![A message](../screenshots/admin-message.jpg)
- **Site settings → SEO & sharing**: store description for search engines
  and the link preview image.
  ![SEO settings](../screenshots/admin-site-settings-seo.jpg)

### For search engines and link previews

- Every page has a title, description, **canonical URL**, Open Graph and
  Twitter tags. Product links preview with the product photo, price and short
  description; other pages with the store's preview image, or this generated
  card (`/og-image`):

  ![Generated share card](../screenshots/store-share-card.jpg)

- `/sitemap.xml`: home, About, Contact, info pages, visible collections and
  products (with photos). Drafts and hidden collections never appear.
- `/robots.txt`: blocks the admin, the API and search results; keeps product
  photos crawlable.
- Structured data (JSON-LD): the store (`OnlineStore`), the website, products
  (price in USD, in stock / sold out), breadcrumbs, FAQs.
- `ALLOW_SEARCH_INDEXING=false` in `.env` hides a test server from search
  engines.

## How it was checked

| Check                           | Result                                                                  |
| ------------------------------- | ----------------------------------------------------------------------- |
| `npm run typecheck`             | passes                                                                  |
| `npm run lint`                  | passes                                                                  |
| `npm run format:check`          | passes                                                                  |
| `npm run test:int` (Vitest)     | 149 tests pass (47 before this work)                                    |
| `npm run test:e2e` (Playwright) | 28 tests pass against `npm run dev` and against `npm start`             |
| `npm run build`                 | passes                                                                  |
| Phone layout (390 px)           | checked: ![Returns on a phone](../screenshots/store-returns-mobile.jpg) |

New tests: `pages`, `seed-pages`, `contact` and `seo` integration specs, and
`pages`, `contact` and `seo` browser specs. The contact browser test sends one
real message from `e2e-contact@example.com` and deletes it afterwards.

## Try it

```powershell
git fetch origin
git switch claude/project-thread-petox9
npm install
npm run seed:pages   # on your existing store: adds the 6 starter pages
# or, on an empty store: npm run seed
npm run dev
```

Then open `/delivery`, `/faq`, `/contact` (send yourself a message, then find
it in the admin under Customers → Messages), `/sitemap.xml`, `/robots.txt`
and `/og-image`.

## How it was built

The schema (Pages, Messages, SEO settings), the shared helpers
(`src/lib/pages.ts`, `src/lib/seo.ts`, placeholder highlighting) and the
Payload types were done first, then four parts were built in parallel: the
starter copy and seeding, the SEO files, the Contact form, and the page
template with the footer. They were then reviewed, combined and tested
together. Commits are split by feature (`git log --oneline`).

## Before going live

- Rewrite each starter page and untick "Contains placeholder text". The
  wording is a starting point, not legal advice; consider a professional
  review of the Privacy policy and Terms.
- Selling homemade sauces: check which California food registration or
  permit applies to your sauces and whether it limits shipping, and add the
  details to the Delivery page and FAQ if needed.
- Set `NEXT_PUBLIC_SERVER_URL` to the real `https://` domain.

## Not done yet (later phases)

- Email notification when a message arrives, and replying from the admin
  (needs an email provider).
- A shared rate-limit store if the site ever runs on several servers.
- Return and shipping policy structured data (`MerchantReturnPolicy`,
  shipping details) once delivery prices are final in Phase 2.
