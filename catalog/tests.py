"""
Automated tests for the catalog app.

Run them with:

    python manage.py test

Django creates a throwaway test database for each run (your real db.sqlite3 is
never touched), and every test runs inside a transaction that is rolled back
afterwards, so tests can't affect each other.

Uploaded test images go to a temporary MEDIA_ROOT (see MediaTestCase) that is
deleted at the end, so your media/ folder isn't touched either.
"""

import shutil
import tempfile
from decimal import Decimal
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.template import Context, Template
from django.test import TestCase, override_settings
from django.urls import reverse
from PIL import Image

from .models import Category, Product, ProductImage, SiteSettings
from .templatetags.store_extras import money

TEMP_MEDIA_ROOT = tempfile.mkdtemp(prefix="store-test-media-")


def make_upload(size=(3000, 2000), mode="RGB", fmt="JPEG", name="photo.jpg") -> SimpleUploadedFile:
    """An in-memory image file, shaped like a browser upload."""
    buffer = BytesIO()
    Image.new(mode, size, color="red" if mode == "RGB" else (255, 0, 0, 128)).save(buffer, format=fmt)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type=f"image/{fmt.lower()}")


@override_settings(MEDIA_ROOT=TEMP_MEDIA_ROOT)
class MediaTestCase(TestCase):
    """Base class: shared fixtures + temporary media folder."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA_ROOT, ignore_errors=True)

    @classmethod
    def setUpTestData(cls):
        # setUpTestData runs once per class (faster than setUp per test).
        cls.sauces = Category.objects.create(name="Sauces", slug="sauces")
        cls.hidden_category = Category.objects.create(name="Hidden", slug="hidden", is_active=False)
        cls.chili = Product.objects.create(
            category=cls.sauces, name="Garlic Chili Crisp", slug="garlic-chili-crisp",
            price=Decimal("14.00"), stock=10, is_featured=True,
        )
        cls.hidden_product = Product.objects.create(
            category=cls.sauces, name="Secret Sauce", slug="secret-sauce",
            price=Decimal("9.00"), stock=5, is_active=False,
        )
        cls.in_hidden_category = Product.objects.create(
            category=cls.hidden_category, name="Ghost Item", slug="ghost-item",
            price=Decimal("5.00"), stock=1,
        )


# =============================================================================
# Models
# =============================================================================


class SiteSettingsTests(TestCase):
    def test_load_creates_single_row(self):
        first = SiteSettings.load()
        second = SiteSettings.load()
        self.assertEqual(first.pk, SiteSettings.SINGLETON_PK)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(SiteSettings.objects.count(), 1)

    def test_saving_a_new_instance_overwrites_the_singleton(self):
        SiteSettings.load()
        SiteSettings(store_name="Renamed").save()
        self.assertEqual(SiteSettings.objects.count(), 1)
        self.assertEqual(SiteSettings.load().store_name, "Renamed")

    def test_delete_is_a_no_op(self):
        settings_row = SiteSettings.load()
        settings_row.delete()
        self.assertTrue(SiteSettings.objects.exists())

    def test_whatsapp_link(self):
        settings_row = SiteSettings.load()
        self.assertEqual(settings_row.whatsapp_link, "")
        settings_row.whatsapp_number = "14155550123"
        self.assertEqual(settings_row.whatsapp_link, "https://wa.me/14155550123")

    def test_whatsapp_number_rejects_plus_and_spaces(self):
        settings_row = SiteSettings.load()
        settings_row.whatsapp_number = "+1 415 555 0123"
        with self.assertRaises(ValidationError):
            settings_row.full_clean()


class ProductModelTests(MediaTestCase):
    def test_available_excludes_hidden_products_and_hidden_categories(self):
        available = set(Product.objects.available())
        self.assertEqual(available, {self.chili})

    def test_compare_at_price_must_be_higher_than_price(self):
        product = Product(category=self.sauces, name="X", slug="x", price=Decimal("10"), compare_at_price=Decimal("10"))
        with self.assertRaises(ValidationError) as ctx:
            product.full_clean()
        self.assertIn("compare_at_price", ctx.exception.message_dict)

    def test_sale_and_stock_flags(self):
        product = Product(price=Decimal("10"), compare_at_price=Decimal("15"), stock=2)
        self.assertTrue(product.is_on_sale)
        self.assertTrue(product.in_stock)
        self.assertTrue(product.is_low_stock)  # threshold is 3
        product.stock = 0
        self.assertFalse(product.in_stock)
        self.assertFalse(product.is_low_stock)

    def test_cannot_delete_collection_that_has_products(self):
        from django.db.models import ProtectedError

        with self.assertRaises(ProtectedError):
            self.sauces.delete()


class ImageProcessingTests(MediaTestCase):
    def test_large_photo_is_shrunk_and_saved_as_jpeg(self):
        photo = ProductImage.objects.create(product=self.chili, image=make_upload(size=(4000, 3000)))
        with Image.open(photo.image.path) as stored:
            self.assertEqual(max(stored.size), 1600)  # settings.STORE_IMAGE_MAX_PX
            self.assertEqual(stored.format, "JPEG")
        self.assertTrue(photo.image.name.startswith("products/"))

    def test_small_photo_is_not_enlarged(self):
        photo = ProductImage.objects.create(product=self.chili, image=make_upload(size=(400, 300)))
        with Image.open(photo.image.path) as stored:
            self.assertEqual(stored.size, (400, 300))

    def test_transparent_image_stays_png(self):
        settings_row = SiteSettings.load()
        settings_row.logo = make_upload(size=(1000, 400), mode="RGBA", fmt="PNG", name="logo.png")
        settings_row.save()
        with Image.open(settings_row.logo.path) as stored:
            self.assertEqual(stored.format, "PNG")
            self.assertEqual(stored.mode, "RGBA")
            self.assertEqual(max(stored.size), 800)  # logos are capped at 800 px

    def test_deleting_a_photo_removes_its_file(self):
        photo = ProductImage.objects.create(product=self.chili, image=make_upload(size=(100, 100)))
        storage, name = photo.image.storage, photo.image.name
        # captureOnCommitCallbacks runs transaction.on_commit callbacks, which
        # otherwise never fire inside a test's rolled-back transaction.
        with self.captureOnCommitCallbacks(execute=True):
            photo.delete()
        self.assertFalse(storage.exists(name))


# =============================================================================
# Template filters
# =============================================================================


class MoneyFilterTests(TestCase):
    def test_usd_formatting(self):
        self.assertEqual(money(Decimal("1234.5"), "USD"), "$1,234.50")
        self.assertEqual(money(Decimal("0.005"), "USD"), "$0.01")  # rounds half up

    def test_zero_decimal_currency(self):
        self.assertEqual(money(Decimal("1500.4"), "JPY"), "¥1,500")

    def test_unknown_currency_uses_code(self):
        self.assertEqual(money(Decimal("10"), "CHF"), "10.00 CHF")

    def test_empty_value(self):
        self.assertEqual(money(None), "")

    def test_paragraphs_escapes_html(self):
        rendered = Template("{% load store_extras %}{{ text|paragraphs }}").render(
            Context({"text": "Hello <script>x</script>\n\nSecond"})
        )
        self.assertEqual(rendered, "<p>Hello &lt;script&gt;x&lt;/script&gt;</p><p>Second</p>")


# =============================================================================
# Storefront views
# =============================================================================


class StorefrontViewTests(MediaTestCase):
    def test_home_shows_featured_and_collections(self):
        response = self.client.get(reverse("catalog:home"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Garlic Chili Crisp")
        self.assertContains(response, "Sauces")
        self.assertNotContains(response, "Secret Sauce")
        self.assertNotContains(response, "Hidden")  # hidden collection not in menu

    def test_category_page_lists_only_available_products(self):
        response = self.client.get(reverse("catalog:category", args=["sauces"]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(response.context["products"]), [self.chili])

    def test_hidden_category_returns_404(self):
        response = self.client.get(reverse("catalog:category", args=["hidden"]))
        self.assertEqual(response.status_code, 404)

    def test_product_page(self):
        response = self.client.get(self.chili.get_absolute_url())
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "$14.00")
        self.assertContains(response, "In stock")

    def test_hidden_product_returns_404(self):
        for product in (self.hidden_product, self.in_hidden_category):
            with self.subTest(product=product.slug):
                response = self.client.get(product.get_absolute_url())
                self.assertEqual(response.status_code, 404)

    def test_sort_by_price(self):
        Product.objects.create(category=self.sauces, name="Cheap Sauce", slug="cheap", price=Decimal("1.00"), stock=1)
        response = self.client.get(reverse("catalog:category", args=["sauces"]), {"sort": "price-asc"})
        names = [p.name for p in response.context["products"]]
        self.assertEqual(names, ["Cheap Sauce", "Garlic Chili Crisp"])

    def test_invalid_sort_falls_back_to_default(self):
        response = self.client.get(reverse("catalog:category", args=["sauces"]), {"sort": "password"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context["current_sort"], "newest")

    def test_search(self):
        response = self.client.get(reverse("catalog:search"), {"q": "chili"})
        self.assertEqual(list(response.context["products"]), [self.chili])
        response = self.client.get(reverse("catalog:search"), {"q": "secret"})
        self.assertEqual(list(response.context["products"]), [])  # hidden product never found

    def test_about_page(self):
        response = self.client.get(reverse("catalog:about"))
        self.assertEqual(response.status_code, 200)


# =============================================================================
# Admin smoke tests (pages load for a logged-in staff user)
# =============================================================================


class AdminTests(MediaTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_superuser("owner", "owner@example.com", "pw-for-tests-only")
        self.client.force_login(self.user)

    def test_admin_pages_load(self):
        for url_name, args in [
            ("admin:catalog_product_changelist", []),
            ("admin:catalog_product_add", []),
            ("admin:catalog_product_change", [self.chili.pk]),
            ("admin:catalog_category_changelist", []),
        ]:
            with self.subTest(url_name=url_name):
                self.assertEqual(self.client.get(reverse(url_name, args=args)).status_code, 200)

    def test_site_settings_list_redirects_to_the_single_row(self):
        response = self.client.get(reverse("admin:catalog_sitesettings_changelist"))
        self.assertRedirects(response, reverse("admin:catalog_sitesettings_change", args=[1]))

    def test_stock_filter(self):
        url = reverse("admin:catalog_product_changelist")
        response = self.client.get(url, {"stock_status": "low"})
        self.assertEqual(list(response.context["cl"].queryset), [self.in_hidden_category])  # stock 1
