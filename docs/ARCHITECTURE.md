# Architecture

How the store is put together, and the reasoning behind each choice. Written for
a developer reading the code for the first time. Phase 1 state; later phases
add sections here.

## Big picture

```mermaid
flowchart LR
    Browser -->|HTTP request| Router["config/urls.py"]
    Router -->|/admin/...| Admin["Django admin<br/>catalog/admin.py"]
    Router -->|/, /shop/, /product/, /search/, /about/| Views["catalog/views.py"]
    Views -->|ORM queries| Models["catalog/models.py"]
    Admin --> Models
    Models --> DB[("SQLite<br/>db.sqlite3")]
    Views -->|context| Templates["templates/ + catalog/templates/"]
    Templates -->|HTML| Browser
    Models -->|ImageField| Media[("media/<br/>uploaded photos")]
```

It is a classic server-rendered Django app: every page is HTML built on the
server from templates. No front-end framework and no build step. JavaScript
(`static/js/store.js`, ~40 lines) only enhances pages that already work without it.

**Why server-rendered rather than a React/Next.js front end?** For a catalog
of tens or hundreds of products, server-rendered HTML is fast on slow
connections (shoppers abroad on mobile data), indexes well in search engines,
and keeps the whole store in one codebase and one language. Interactivity in
Phase 2 (cart counts, option pickers) can be added with small scripts or htmx
without changing this structure.

## Data model

```mermaid
erDiagram
    Category ||--o{ Product : "has (PROTECT)"
    Product ||--o{ ProductImage : "has (CASCADE)"
    SiteSettings {
        int id "always 1"
        string store_name
        image logo
        string accent_colour "#RRGGBB"
        string hero_heading
        text about_text
        string whatsapp_number "digits only"
    }
    Category {
        string name UK
        slug slug UK
        image image
        int sort_order
        bool is_active
    }
    Product {
        fk category
        string name
        slug slug UK
        decimal price "10,2"
        decimal compare_at_price "nullable"
        int stock
        bool is_active
        bool is_featured
    }
    ProductImage {
        fk product
        image image
        string alt_text
        int sort_order
    }
```

Design decisions, with the line of code they live in:

| Decision | Where | Why |
| --- | --- | --- |
| Money is `DecimalField(10, 2)`, never `float` | `Product.price` | Floats can't represent most cents exactly (`0.1 + 0.2 != 0.3`). Stripe takes integer cents; we convert at checkout in Phase 3. |
| `on_delete=PROTECT` from Product to Category | `Product.category` | Deleting a collection must never silently delete its products. The admin shows a "cannot delete" page instead. |
| Visibility is a flag, not a delete | `is_active` on Category and Product | Hide seasonal or sold-out items without losing them, and (Phase 2) without breaking past orders that reference them. |
| One query rule for "what shoppers see" | `ProductQuerySet.available()` | Product **and** its collection must be visible. Every storefront view goes through it, so a hidden product 404s even by direct URL. |
| Slugs in URLs | `slug` fields | Readable, SEO-friendly URLs (`/product/linen-wrap-dress/`). The admin pre-fills them from the name. |
| Singleton settings row | `SiteSettings.load()` | Store text/logo/colour editable without code. `save()` forces `pk=1`; the admin hides Add/Delete and skips the list screen. |
| Photos processed on upload | `catalog/images.py` | Phone photos are 3-8 MB and often rotated via EXIF. We rotate, shrink to 1600 px and re-encode once, so pages stay fast and GPS metadata is stripped. |
| Random file names | `UploadTo` | No clashes, and a replaced photo gets a new URL (no stale browser cache). |
| Files deleted with their rows | `catalog/signals.py` | Django never deletes files itself. Deletion runs in `transaction.on_commit` so a rolled-back delete keeps its file. |

Phase 2 adds a `ProductVariant` model (size, bottle size, ring size), each with
its own stock and optional price, plus an `orders` app with `Order` and
`OrderItem`. Order lines will copy the product name and price at the moment of
purchase, so later edits to a product never change past orders.

## Request flow example: a product page

1. `GET /product/linen-wrap-dress/` matches `path("product/<slug:slug>/", ProductDetailView)` in `catalog/urls.py`.
2. `ProductDetailView.get_queryset()` returns `Product.objects.available().select_related("category").with_images()`.
   `DetailView` filters it by `slug` and raises 404 if nothing matches.
3. The page costs **6 SQL queries** in total, however many photos or related products there are: 1 for the
   product with its collection (JOIN), 1 for its photos (prefetch), 2 for related products and their photos,
   and 2 from the context processor (`SiteSettings`, menu). Home and collection pages are also 6; search is 5.
4. `catalog/product_detail.html` extends `base.html` and renders. `{{ product.price|money }}` comes from
   `catalog/templatetags/store_extras.py`.

## Query performance notes

- Grid pages use `.with_images()` (`prefetch_related("images")`) and `Product.primary_image` reads from the
  prefetched list, so a page of 12 products costs 2 queries for the grid, not 13 (the "N+1" problem).
- The admin product list uses `select_related("category")` + `prefetch_related("images")` for the same reason,
  and the collection list annotates `Count("products")` in one `GROUP BY`.
- `Product` has a composite index on `(category, is_active)` for the main storefront filter.

## Security notes

- `SECRET_KEY` must come from the environment when `DEBUG` is off; start-up fails loudly otherwise.
- Admin path is configurable (`DJANGO_ADMIN_URL`) to reduce automated login attempts once public.
- All text typed in the admin is HTML-escaped on output (`|paragraphs` uses `format_html_join`).
  The accent colour is validated as `#RRGGBB` before it is printed into a `<style>` tag.
- Sorting uses a whitelist (`SORT_OPTIONS`), never a raw `order_by(request.GET[...])`.
- Card details will never touch this server: Phase 3 uses Stripe's hosted Checkout page.

## Testing

`python manage.py test` runs `catalog/tests.py` (30 tests): models and validation, image processing (resize,
PNG transparency, file deletion), template filters (including HTML escaping), every storefront view
(visibility rules, 404s, sorting, search) and admin smoke tests. Tests use a throwaway database and a temporary
`MEDIA_ROOT`.
