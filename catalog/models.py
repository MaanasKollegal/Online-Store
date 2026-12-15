"""
Database models for the catalog: what the store sells and how the site looks.

Each class below becomes one database table (Django's ORM writes the SQL).
After changing a model, run:

    python manage.py makemigrations   # writes a migration file describing the change
    python manage.py migrate          # applies it to db.sqlite3

Tables in this app
------------------
    SiteSettings   one row: store name, logo, home-page text, contact details, colours
    Category       a collection, e.g. "Clothing", "Sauces", "Jewelry"
    Product        an item for sale; belongs to one Category
    ProductImage   a photo of a Product (a product can have many, in a set order)

    Category 1 ──< Product 1 ──< ProductImage

The ``help_text`` on each field is shown under that field in the admin, so it
is written for the store owner rather than for developers.

Phase 2 will add product options (size, bottle size, ...) with their own stock,
plus Cart/Order models in a separate ``orders`` app.
"""

from __future__ import annotations

from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, RegexValidator
from django.db import models
from django.urls import reverse

from .images import UploadTo, optimize_uploaded_image


class TimeStampedModel(models.Model):
    """
    Abstract base class: adds "created" and "last updated" timestamps.

    ``abstract = True`` means no table is created for this class itself;
    its fields are copied into every model that inherits from it.
    """

    created_at = models.DateTimeField(auto_now_add=True)  # set once, on INSERT
    updated_at = models.DateTimeField(auto_now=True)  # refreshed on every save()

    class Meta:
        abstract = True


# =============================================================================
# Site settings (a "singleton": exactly one row)
# =============================================================================

# A colour written as #RRGGBB, e.g. #8A4B3C. Used for the brand accent colour.
hex_colour_validator = RegexValidator(
    regex=r"^#[0-9A-Fa-f]{6}$",
    message="Enter a colour as # followed by 6 hex digits, e.g. #8A4B3C.",
)

# WhatsApp click-to-chat links (https://wa.me/<number>) need the full
# international number with digits only: no "+", spaces, dashes or brackets.
whatsapp_validator = RegexValidator(
    regex=r"^[1-9]\d{6,14}$",
    message="Digits only, starting with the country code, e.g. 14155550123 for a US number.",
)


class SiteSettings(models.Model):
    """
    Store-wide text, images and contact details, editable in the admin.

    Design: a *singleton* model. There is only ever one row (primary key 1).
    ``SiteSettings.load()`` fetches it, creating it with defaults on first use,
    so templates never have to handle "no settings yet". The admin hides the
    "Add" and "Delete" buttons for it (see admin.py).
    """

    SINGLETON_PK = 1

    # --- Branding ---
    store_name = models.CharField(
        max_length=80,
        default="Sample Store",
        help_text="Shown in the header, browser tab and emails.",
    )
    tagline = models.CharField(
        max_length=160,
        blank=True,
        default="Clothing, sauces and small jewelry, shipped worldwide",
        help_text="A short line under the store name on the home page.",
    )
    logo = models.ImageField(
        upload_to=UploadTo("branding"),
        blank=True,
        help_text=(
            "Your logo. A PNG with a transparent background works best. "
            "If empty, the store name is shown as text instead."
        ),
    )
    accent_colour = models.CharField(
        max_length=7,
        default="#8A4B3C",
        validators=[hex_colour_validator],
        help_text="Main brand colour for buttons and links, as #RRGGBB. Pick one from your logo.",
    )

    # --- Home page ---
    hero_heading = models.CharField(
        max_length=120,
        default="Made with care, shipped worldwide",
        help_text="The big headline at the top of the home page.",
    )
    hero_text = models.TextField(
        blank=True,
        default=(
            "Clothing, small-batch sauces and handpicked jewelry. "
            "Browse a collection below to get started."
        ),
        help_text="One or two sentences under the headline.",
    )
    hero_image = models.ImageField(
        upload_to=UploadTo("branding"),
        blank=True,
        help_text="Optional wide photo for the top of the home page (landscape, at least 1600 px wide).",
    )
    announcement = models.CharField(
        max_length=160,
        blank=True,
        help_text='Optional banner at the very top of every page, e.g. "Free shipping over $75". Leave empty to hide it.',
    )

    # --- About & contact ---
    about_text = models.TextField(
        blank=True,
        default=(
            "We are a small, independent shop selling women's clothing, "
            "homemade sauces and minor jewelry to customers around the world."
        ),
        help_text="Shown on the About page and in the footer. Blank lines start new paragraphs.",
    )
    contact_email = models.EmailField(
        blank=True,
        help_text="Public contact email shown in the footer.",
    )
    whatsapp_number = models.CharField(
        max_length=15,
        blank=True,
        validators=[whatsapp_validator],
        help_text=(
            "Your WhatsApp number in international format, digits only "
            "(e.g. 14155550123). Adds 'Ask on WhatsApp' links. Leave empty to hide them."
        ),
    )
    instagram_url = models.URLField(
        blank=True,
        help_text="Optional link to your Instagram page.",
    )

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "site settings"
        verbose_name_plural = "site settings"

    def __str__(self) -> str:
        return "Site settings"

    def save(self, *args, **kwargs):
        # Force the single row to always be pk=1, whatever the caller passed.
        self.pk = self.SINGLETON_PK
        optimize_uploaded_image(self.logo, max_px=800)  # logos don't need to be huge
        optimize_uploaded_image(self.hero_image, max_px=2400)  # full-width banner
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        # The settings row must always exist; deleting it is a no-op.
        return (0, {})

    @classmethod
    def load(cls) -> "SiteSettings":
        """Return the one settings row, creating it with defaults if needed."""
        obj, _created = cls.objects.get_or_create(pk=cls.SINGLETON_PK)
        return obj

    @property
    def whatsapp_link(self) -> str:
        """https://wa.me/<number> click-to-chat link, or "" if no number is set."""
        return f"https://wa.me/{self.whatsapp_number}" if self.whatsapp_number else ""


# =============================================================================
# Categories ("collections" on the storefront)
# =============================================================================


class CategoryQuerySet(models.QuerySet):
    def visible(self) -> "CategoryQuerySet":
        """Collections shoppers may see."""
        return self.filter(is_active=True)


class Category(TimeStampedModel):
    """A collection of products, e.g. Clothing, Sauces, Jewelry."""

    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(
        max_length=80,
        unique=True,
        help_text="The web address part, e.g. 'sauces' gives /shop/sauces/. Filled in from the name automatically.",
    )
    tagline = models.CharField(
        max_length=160,
        blank=True,
        help_text="One short line shown on the collection's card on the home page.",
    )
    description = models.TextField(
        blank=True,
        help_text="Shown at the top of the collection page.",
    )
    image = models.ImageField(
        upload_to=UploadTo("categories"),
        blank=True,
        help_text="Cover photo for the collection's card on the home page (square works best).",
    )
    sort_order = models.PositiveSmallIntegerField(
        default=0,
        help_text="Lower numbers appear first in the menu and on the home page.",
    )
    is_active = models.BooleanField(
        "visible in store",
        default=True,
        help_text="Untick to hide the whole collection (and its products) from shoppers.",
    )

    objects = CategoryQuerySet.as_manager()

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name = "collection"
        verbose_name_plural = "collections"

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs):
        optimize_uploaded_image(self.image)
        super().save(*args, **kwargs)

    def get_absolute_url(self) -> str:
        # reverse() builds the URL from the route name in catalog/urls.py, so
        # changing a URL pattern never breaks links in templates.
        return reverse("catalog:category", kwargs={"slug": self.slug})


# =============================================================================
# Products
# =============================================================================


class ProductQuerySet(models.QuerySet):
    """
    Reusable query filters, chainable like built-in ones:
        Product.objects.available().featured()
    """

    def available(self) -> "ProductQuerySet":
        """Products shoppers may see: product AND its collection are visible."""
        return self.filter(is_active=True, category__is_active=True)

    def featured(self) -> "ProductQuerySet":
        return self.filter(is_featured=True)

    def with_images(self) -> "ProductQuerySet":
        """
        Fetch each product's photos in ONE extra query instead of one query per
        product (avoids the "N+1 queries" problem on grid pages).
        """
        return self.prefetch_related("images")


class Product(TimeStampedModel):
    """An item for sale."""

    category = models.ForeignKey(
        Category,
        # PROTECT: refuse to delete a collection that still has products,
        # rather than silently deleting the products with it (CASCADE).
        on_delete=models.PROTECT,
        related_name="products",
        verbose_name="collection",
    )
    name = models.CharField(max_length=120)
    slug = models.SlugField(
        max_length=140,
        unique=True,
        help_text="The web address part, e.g. /product/silk-wrap-dress/. Filled in from the name automatically.",
    )
    short_description = models.CharField(
        max_length=200,
        blank=True,
        help_text="One line shown under the name on the product page.",
    )
    description = models.TextField(
        blank=True,
        help_text="Full details: materials, ingredients, care, sizing. Blank lines start new paragraphs.",
    )

    # Money is stored as Decimal, never float: floats cannot represent most
    # decimal fractions exactly (0.1 + 0.2 != 0.3), which causes cents to drift.
    # Stripe (Phase 3) wants integer cents; we convert at that point.
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
        help_text=f"Price in {settings.STORE_CURRENCY}, e.g. 24.00",
    )
    compare_at_price = models.DecimalField(
        "original price",
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
        help_text="Optional. Fill in to show this item as on sale: the original price is shown crossed out.",
    )
    stock = models.PositiveIntegerField(
        default=0,
        help_text="How many you have available. At 0 the product shows as sold out.",
    )
    is_active = models.BooleanField(
        "visible in store",
        default=True,
        help_text="Untick to hide this product from shoppers without deleting it.",
    )
    is_featured = models.BooleanField(
        "featured on home page",
        default=False,
        help_text="Tick to show this product in the 'Featured' section on the home page.",
    )

    objects = ProductQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at"]  # newest first by default
        indexes = [
            # Speeds up the most common storefront query: visible products in a collection.
            models.Index(fields=["category", "is_active"]),
        ]

    def __str__(self) -> str:
        return self.name

    def clean(self):
        """
        Cross-field validation. Django's admin calls clean() before saving and
        shows any ValidationError next to the field it names.
        """
        super().clean()
        if self.compare_at_price is not None and self.price is not None:
            if self.compare_at_price <= self.price:
                raise ValidationError(
                    {"compare_at_price": "The original price must be higher than the price, or left empty."}
                )

    def get_absolute_url(self) -> str:
        return reverse("catalog:product", kwargs={"slug": self.slug})

    # --- Convenience properties used by templates ---

    @property
    def in_stock(self) -> bool:
        return self.stock > 0

    @property
    def is_low_stock(self) -> bool:
        return 0 < self.stock <= settings.STORE_LOW_STOCK_THRESHOLD

    @property
    def is_on_sale(self) -> bool:
        return self.compare_at_price is not None and self.compare_at_price > self.price

    @property
    def primary_image(self) -> "ProductImage | None":
        """
        The first photo by sort order, or None.

        Uses ``self.images.all()`` (not ``.first()``) on purpose: ``.all()``
        reuses rows already loaded by ``prefetch_related("images")``, while
        ``.first()`` would run a new query for every product in a grid.
        """
        images = list(self.images.all())
        return images[0] if images else None


class ProductImage(models.Model):
    """A photo of a product. The one with the lowest sort order is the main photo."""

    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,  # deleting a product deletes its photo records
        related_name="images",
    )
    image = models.ImageField(upload_to=UploadTo("products"))
    alt_text = models.CharField(
        "description for screen readers",
        max_length=160,
        blank=True,
        help_text="Describe the photo in a few words, e.g. 'Red silk dress, front view'. Helps blind shoppers and search engines.",
    )
    sort_order = models.PositiveSmallIntegerField(
        default=0,
        help_text="Lower numbers appear first. The first photo is the main one.",
    )

    class Meta:
        ordering = ["sort_order", "id"]
        verbose_name = "photo"
        verbose_name_plural = "photos"

    def __str__(self) -> str:
        return f"Photo of {self.product}"

    def save(self, *args, **kwargs):
        optimize_uploaded_image(self.image)
        super().save(*args, **kwargs)
