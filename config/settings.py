"""
Django settings for the online store.

How settings work here
----------------------
Django reads this module once at start-up. Anything that differs between
machines (your laptop vs. the future live server) or that is secret (keys)
is read from *environment variables*, which in turn can come from a local
``.env`` file (loaded by python-dotenv just below). Everything else is fixed
in code.

See ``.env.example`` for every variable and what it does.

Django reference: https://docs.djangoproject.com/en/5.2/ref/settings/
"""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

# -----------------------------------------------------------------------------
# Paths
# -----------------------------------------------------------------------------

# BASE_DIR is the project root (the folder that contains manage.py).
# settings.py lives in <root>/config/settings.py, hence .parent.parent.
BASE_DIR = Path(__file__).resolve().parent.parent

# Load <root>/.env into os.environ *if it exists*. Values already set in the
# real environment win (override=False), which is what hosting providers expect.
load_dotenv(BASE_DIR / ".env", override=False)


def env_bool(name: str, default: bool) -> bool:
    """Read an environment variable as a boolean ("1", "true", "yes" -> True)."""
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str) -> list[str]:
    """Read a comma-separated environment variable as a list of strings."""
    raw = os.environ.get(name) or default
    return [item.strip() for item in raw.split(",") if item.strip()]


# -----------------------------------------------------------------------------
# Core security settings
# -----------------------------------------------------------------------------

# DEBUG=True shows detailed error pages and lets Django serve uploaded photos.
# It defaults to True because this is a local prototype; a live server must set
# DJANGO_DEBUG=0.
DEBUG = env_bool("DJANGO_DEBUG", default=True)

# Used to sign session cookies, password-reset links, etc.
# In development we fall back to a fixed, obviously-insecure key so the project
# runs with zero setup. In production (DEBUG off) a missing key is a hard error.
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "").strip()
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "django-insecure-local-development-only-do-not-use-in-production"
    else:
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY when DJANGO_DEBUG is off.")

# Host names the site may be served under (protects against Host-header attacks).
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

# The admin's URL prefix, e.g. "admin/" -> http://localhost:8000/admin/
ADMIN_URL = os.environ.get("DJANGO_ADMIN_URL", "admin/").strip() or "admin/"
if not ADMIN_URL.endswith("/"):
    ADMIN_URL += "/"


# -----------------------------------------------------------------------------
# Installed apps
# -----------------------------------------------------------------------------
# Order matters a little: Django looks for templates/static files in app order.

INSTALLED_APPS = [
    # Django's built-in apps.
    "django.contrib.admin",  # the no-code admin site used to manage the store
    "django.contrib.auth",  # users, passwords, permissions (admin logins)
    "django.contrib.contenttypes",  # generic framework the admin & auth rely on
    "django.contrib.sessions",  # server-side sessions (the cart will use these in Phase 2)
    "django.contrib.messages",  # one-off notices like "Product saved"
    "django.contrib.staticfiles",  # serves CSS/JS during development
    # Our apps.
    "catalog.apps.CatalogConfig",  # categories, products, photos, site settings
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        # Project-wide templates (base layout, error pages) live in <root>/templates.
        "DIRS": [BASE_DIR / "templates"],
        # Also look in each app's own "templates/" folder (catalog/templates/...).
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
                # Ours: adds site settings + the category menu to every page.
                "catalog.context_processors.store",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"


# -----------------------------------------------------------------------------
# Database
# -----------------------------------------------------------------------------
# SQLite = a single file (db.sqlite3) next to manage.py. Perfect for a prototype
# and even a small live store. Switching to PostgreSQL later is a settings change
# plus a data copy; the models and code stay the same.

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}


# -----------------------------------------------------------------------------
# Passwords (admin logins)
# -----------------------------------------------------------------------------

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


# -----------------------------------------------------------------------------
# Language & time
# -----------------------------------------------------------------------------

LANGUAGE_CODE = "en-us"

# Dates are *stored* in UTC (USE_TZ=True) and *shown* in this zone.
TIME_ZONE = os.environ.get("DJANGO_TIME_ZONE", "America/Los_Angeles")
USE_I18N = True
USE_TZ = True


# -----------------------------------------------------------------------------
# Static files (CSS, JavaScript, icons that ship with the code)
# -----------------------------------------------------------------------------

STATIC_URL = "static/"
STATICFILES_DIRS = [BASE_DIR / "static"]  # our hand-written CSS/JS
STATIC_ROOT = BASE_DIR / "staticfiles"  # where `collectstatic` gathers files for deployment


# -----------------------------------------------------------------------------
# Media files (photos uploaded through the admin)
# -----------------------------------------------------------------------------
# Uploaded files are user *data*, so they live outside the code in <root>/media
# (git-ignored). In development Django serves them itself (see config/urls.py).

MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

# Longest side, in pixels, that uploaded photos are shrunk to (see catalog/images.py).
# 1600 px is sharp on large screens while keeping files around 200-400 KB.
STORE_IMAGE_MAX_PX = 1600


# -----------------------------------------------------------------------------
# Store-specific settings
# -----------------------------------------------------------------------------

# ISO 4217 code for the currency prices are entered in. Used for display now,
# and passed to Stripe in Phase 3 (Stripe then converts to the shopper's local
# currency with Adaptive Pricing).
STORE_CURRENCY = os.environ.get("STORE_CURRENCY", "USD").strip().upper()

# How many products to show per page on collection and search pages.
STORE_PRODUCTS_PER_PAGE = 12

# A product counts as "low stock" (flagged in the admin) at or below this number.
STORE_LOW_STOCK_THRESHOLD = 3


# -----------------------------------------------------------------------------
# Misc
# -----------------------------------------------------------------------------

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
