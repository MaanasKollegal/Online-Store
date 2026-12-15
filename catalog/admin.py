"""
Admin site configuration: the no-code back office at /admin/.

Django generates add/edit/list screens for every model registered here.
Each ``ModelAdmin`` class tunes one of those screens:

    list_display    columns in the list view
    list_editable   columns you can edit directly in the list (then "Save")
    list_filter     filters in the right-hand sidebar
    search_fields   what the search box searches
    fieldsets       how the edit form is grouped into sections
    inlines         related rows edited on the same page (photos under a product)

Reference: https://docs.djangoproject.com/en/5.2/ref/contrib/admin/
"""

from django.conf import settings
from django.contrib import admin, messages
from django.db.models import Count, QuerySet
from django.http import HttpRequest, HttpResponseRedirect
from django.urls import reverse
from django.utils.html import format_html

from .models import Category, Product, ProductImage, SiteSettings

# -----------------------------------------------------------------------------
# Admin-wide branding (titles on every admin page)
# -----------------------------------------------------------------------------
admin.site.site_header = "Store admin"  # big title in the admin's top bar
admin.site.site_title = "Store admin"  # browser tab suffix
admin.site.index_title = "Manage your store"  # heading on the admin home page
admin.site.site_url = "/"  # the "View site" link
# Hide the left-hand app menu on every admin page: it duplicates the admin home
# page and takes ~300px that the product list needs for its columns.
admin.site.enable_nav_sidebar = False


def thumbnail(image_field, size: int = 60) -> str:
    """
    Small <img> preview for list and edit screens.

    format_html() escapes the values it inserts, so a file name can never
    inject HTML into the admin page.
    """
    if not image_field:
        return "—"
    return format_html(
        '<img src="{}" alt="" style="width:{}px;height:{}px;object-fit:cover;border-radius:6px;">',
        image_field.url,
        size,
        size,
    )


# =============================================================================
# Site settings (singleton)
# =============================================================================


@admin.register(SiteSettings)
class SiteSettingsAdmin(admin.ModelAdmin):
    """
    Only one SiteSettings row exists, so the usual "list of rows" screen is
    pointless: clicking "Site settings" goes straight to the edit form, and the
    Add / Delete buttons are hidden.
    """

    fieldsets = [
        ("Branding", {"fields": ["store_name", "tagline", "logo", "logo_preview", "accent_colour"]}),
        (
            "Home page",
            {"fields": ["hero_heading", "hero_text", "hero_image", "hero_preview", "announcement"]},
        ),
        ("About & contact", {"fields": ["about_text", "contact_email", "whatsapp_number", "instagram_url"]}),
    ]
    readonly_fields = ["logo_preview", "hero_preview"]

    @admin.display(description="Current logo")
    def logo_preview(self, obj: SiteSettings) -> str:
        return thumbnail(obj.logo, size=120)

    @admin.display(description="Current home photo")
    def hero_preview(self, obj: SiteSettings) -> str:
        return thumbnail(obj.hero_image, size=120)

    def has_add_permission(self, request: HttpRequest) -> bool:
        return not SiteSettings.objects.exists()

    def has_delete_permission(self, request: HttpRequest, obj=None) -> bool:
        return False

    def changelist_view(self, request: HttpRequest, extra_context=None):
        """Skip the list screen: redirect to the single row's edit form."""
        settings_row = SiteSettings.load()
        url = reverse("admin:catalog_sitesettings_change", args=[settings_row.pk])
        return HttpResponseRedirect(url)


# =============================================================================
# Collections
# =============================================================================


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ["name", "preview", "product_count", "sort_order", "is_active"]
    list_display_links = ["name"]
    list_editable = ["sort_order", "is_active"]
    search_fields = ["name", "description"]
    # Typing a name fills in the slug automatically (JavaScript in the admin).
    prepopulated_fields = {"slug": ["name"]}
    fields = ["name", "slug", "tagline", "description", "image", "sort_order", "is_active"]

    def get_queryset(self, request: HttpRequest) -> QuerySet:
        # Count each collection's products in the same SQL query (GROUP BY),
        # instead of one COUNT query per row in the list.
        return super().get_queryset(request).annotate(num_products=Count("products"))

    @admin.display(description="Photo")
    def preview(self, obj: Category) -> str:
        return thumbnail(obj.image)

    @admin.display(description="Products", ordering="num_products")
    def product_count(self, obj: Category) -> int:
        return obj.num_products


# =============================================================================
# Products
# =============================================================================


class ProductImageInline(admin.TabularInline):
    """Photos edited on the product's own page, as rows of a small table."""

    model = ProductImage
    extra = 1  # one empty row ready for a new upload
    fields = ["preview", "image", "alt_text", "sort_order"]
    readonly_fields = ["preview"]

    @admin.display(description="Preview")
    def preview(self, obj: ProductImage) -> str:
        return thumbnail(obj.image, size=80)


class StockStatusFilter(admin.SimpleListFilter):
    """Sidebar filter: In stock / Low stock / Sold out."""

    title = "stock"
    parameter_name = "stock_status"

    def lookups(self, request, model_admin):
        return [
            ("in", "In stock"),
            ("low", f"Low stock (≤ {settings.STORE_LOW_STOCK_THRESHOLD})"),
            ("out", "Sold out"),
        ]

    def queryset(self, request, queryset):
        threshold = settings.STORE_LOW_STOCK_THRESHOLD
        if self.value() == "in":
            return queryset.filter(stock__gt=0)
        if self.value() == "low":
            return queryset.filter(stock__gt=0, stock__lte=threshold)
        if self.value() == "out":
            return queryset.filter(stock=0)
        return queryset


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = [
        "preview",
        "name",
        "category",
        "price",
        "stock",
        "stock_badge",
        "is_active",
        "is_featured",
    ]
    list_display_links = ["preview", "name"]
    # Quick edits straight from the list: change prices/stock for many products, then Save.
    list_editable = ["price", "stock", "is_active", "is_featured"]
    list_filter = ["category", StockStatusFilter, "is_active", "is_featured"]
    search_fields = ["name", "short_description", "description"]
    prepopulated_fields = {"slug": ["name"]}
    list_per_page = 50
    save_on_top = True  # Save buttons at the top too (long forms)
    inlines = [ProductImageInline]
    actions = ["make_visible", "make_hidden", "feature", "unfeature"]

    class Media:
        # Extra stylesheet for this admin screen (narrower price/stock inputs).
        css = {"all": ["catalog_admin/admin.css"]}

    fieldsets = [
        (None, {"fields": ["name", "slug", "category"]}),
        (
            "Price & stock",
            {
                "fields": [("price", "compare_at_price"), "stock"],
                "description": f"Prices are in {settings.STORE_CURRENCY}. Shoppers abroad will see them converted at checkout.",
            },
        ),
        ("Description", {"fields": ["short_description", "description"]}),
        ("Visibility", {"fields": ["is_active", "is_featured"]}),
    ]

    def get_queryset(self, request: HttpRequest) -> QuerySet:
        # select_related: fetch each product's collection with a JOIN;
        # prefetch_related: fetch all photos in one extra query (for thumbnails).
        return super().get_queryset(request).select_related("category").prefetch_related("images")

    # --- Custom columns ---

    @admin.display(description="Photo")
    def preview(self, obj: Product) -> str:
        image = obj.primary_image
        return thumbnail(image.image if image else None)

    @admin.display(description="Status")
    def stock_badge(self, obj: Product) -> str:
        if not obj.in_stock:
            colour, label = "#b42318", "Sold out"
        elif obj.is_low_stock:
            colour, label = "#b54708", "Low stock"
        else:
            colour, label = "#067647", "In stock"
        return format_html('<strong style="color:{}">{}</strong>', colour, label)

    # --- Bulk actions (tick products in the list, pick an action, click Go) ---

    @admin.action(description="Show selected products in the store")
    def make_visible(self, request: HttpRequest, queryset: QuerySet):
        updated = queryset.update(is_active=True)
        self.message_user(request, f"{updated} product(s) are now visible.", messages.SUCCESS)

    @admin.action(description="Hide selected products from the store")
    def make_hidden(self, request: HttpRequest, queryset: QuerySet):
        updated = queryset.update(is_active=False)
        self.message_user(request, f"{updated} product(s) are now hidden.", messages.SUCCESS)

    @admin.action(description="Feature selected products on the home page")
    def feature(self, request: HttpRequest, queryset: QuerySet):
        updated = queryset.update(is_featured=True)
        self.message_user(request, f"{updated} product(s) featured.", messages.SUCCESS)

    @admin.action(description="Remove selected products from the home page")
    def unfeature(self, request: HttpRequest, queryset: QuerySet):
        updated = queryset.update(is_featured=False)
        self.message_user(request, f"{updated} product(s) no longer featured.", messages.SUCCESS)
