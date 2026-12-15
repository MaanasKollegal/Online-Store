# Online Store

A custom online store for women's clothing, small-batch sauces and minor jewelry,
built with **Python + Django 5.2 LTS**. It runs on your laptop as a prototype now,
and is structured so it can go live on a real domain later.

| Phase | What it adds | Status |
| --- | --- | --- |
| 1. Store basics | Collections, product pages, photo galleries, search, no-code admin | **Done** |
| 2. Cart and orders | Cart, sizes/options per product, checkout form, orders with statuses | Next |
| 3. Payments (test mode) | Stripe Checkout, local currencies (Adaptive Pricing), paid orders | Planned |
| 4. Polish | WhatsApp button everywhere, editable policy pages, mobile and SEO polish | Planned |
| 5. Run on your laptop | Windows setup walkthrough | Planned |

Documentation:

- [`docs/ADMIN-GUIDE.md`](docs/ADMIN-GUIDE.md): day-to-day use of the admin (adding products, photos, site text)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): how the code fits together, and why
- [`docs/phases/PHASE-1.md`](docs/phases/PHASE-1.md): what Phase 1 built, file by file

---

## Quick start

You need **Python 3.10 or newer** (3.13 recommended). Check with `python --version`
(Windows: `py --version`).

### Windows (PowerShell)

```powershell
cd path\to\online-store
py -m venv .venv                    # 1. create an isolated Python environment
.venv\Scripts\Activate.ps1          # 2. activate it (prompt shows "(.venv)")
pip install -r requirements.txt     # 3. install Django, Pillow, python-dotenv
Copy-Item .env.example .env         # 4. local settings file (defaults are fine)
python manage.py migrate            # 5. create the database (db.sqlite3)
python manage.py createsuperuser    # 6. create your admin login
python manage.py load_sample_data   # 7. optional: 12 sample products
python manage.py runserver          # 8. start the site
```

If step 2 fails with "running scripts is disabled on this system", run this once
and try again: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### macOS / Linux

```bash
cd path/to/online-store
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py createsuperuser
python manage.py load_sample_data
python manage.py runserver
```

Then open:

- Store: <http://127.0.0.1:8000/>
- Admin: <http://127.0.0.1:8000/admin/> (log in with the user from step 6)

Stop the server with `Ctrl+C`. Next time, only activate the environment (step 2)
and run `python manage.py runserver`.

### In VS Code

Open the `online-store` folder. `.vscode/settings.json` points VS Code at the
`.venv` interpreter, and VS Code will suggest the recommended extensions
(Python, Django templates). Use **Terminal > New Terminal** for the commands above.

---

## Everyday commands

| Command | What it does |
| --- | --- |
| `python manage.py runserver` | Start the site at http://127.0.0.1:8000 |
| `python manage.py test` | Run the automated tests (30 in Phase 1) |
| `python manage.py makemigrations` | After editing `models.py`: write a migration file |
| `python manage.py migrate` | Apply migrations to the database |
| `python manage.py createsuperuser` | Add another admin login |
| `python manage.py load_sample_data --reset` | Re-create the sample products |
| `python manage.py shell` | Python shell with the project loaded (try `from catalog.models import *`) |

---

## Project layout

```
online-store/
├── manage.py                 Django's command-line entry point
├── requirements.txt          Python packages (pinned to compatible ranges)
├── .env.example              Every setting you can put in .env, documented
├── config/                   Project-level configuration
│   ├── settings.py           All settings; secrets come from .env
│   ├── urls.py               Top-level routes (admin + storefront)
│   └── wsgi.py / asgi.py     Entry points for production web servers
├── catalog/                  The store's catalog app
│   ├── models.py             SiteSettings, Category, Product, ProductImage
│   ├── admin.py              The admin screens (no-code back office)
│   ├── views.py              Storefront pages (home, collection, product, search, about)
│   ├── urls.py               Storefront routes
│   ├── images.py             Auto-rotate + shrink uploaded photos
│   ├── signals.py            Delete photo files when their rows are deleted
│   ├── context_processors.py Site settings + menu on every page
│   ├── templatetags/         |money and |paragraphs template filters
│   ├── management/commands/  load_sample_data command
│   ├── migrations/           Database schema history (generated)
│   ├── templates/catalog/    Page templates
│   └── tests.py              Automated tests
├── templates/                Site-wide templates (base layout, 404 page)
├── static/                   CSS, JavaScript, icons (shipped with the code)
├── media/                    Uploaded photos (git-ignored: data, not code)
└── docs/                     Guides and architecture notes
```

---

## Configuration

Settings that change between machines, or are secret, live in `.env`
(git-ignored). See [`.env.example`](.env.example) for the full list. The main ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DJANGO_DEBUG` | `1` | Development mode. Must be `0` on a live server. |
| `DJANGO_SECRET_KEY` | dev-only key | Signs cookies. Required when `DJANGO_DEBUG=0`. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Host names the site answers to. |
| `DJANGO_ADMIN_URL` | `admin/` | Admin path; change it before going live. |
| `STORE_CURRENCY` | `USD` | Currency prices are entered in. |

Store text, logo, colours and contact details are **not** in `.env`: they are
edited in the admin under **Site settings**.
