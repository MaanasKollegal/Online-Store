"""
Management command: fill the store with sample collections and products.

    python manage.py load_sample_data          # add samples (skips ones that exist)
    python manage.py load_sample_data --reset  # delete the samples first, then re-add

Why: so the storefront and admin can be tried out before real products and
photos exist. Product photos are generated on the fly with Pillow (coloured
placeholders with the product name), so nothing is downloaded.

Only rows whose slug appears in SAMPLE_CATALOG are touched, so --reset never
deletes products you added yourself. Delete samples in the admin whenever you
like; nothing else depends on them.

Django runs any module in <app>/management/commands/ as `manage.py <module name>`.
The class must be called Command and subclass BaseCommand.
"""

from __future__ import annotations

from decimal import Decimal
from io import BytesIO

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from PIL import Image, ImageDraw, ImageFont

from catalog.models import Category, Product, ProductImage, SiteSettings

# -----------------------------------------------------------------------------
# Sample content. Each collection has a placeholder colour for its images.
# -----------------------------------------------------------------------------
SAMPLE_CATALOG = [
    {
        "name": "Clothing",
        "slug": "clothing",
        "tagline": "Easy, everyday pieces for women",
        "description": "Breathable fabrics, relaxed fits and colours that work together.",
        "colour": (201, 169, 166),
        "products": [
            {
                "name": "Linen Wrap Dress",
                "price": "68.00",
                "stock": 8,
                "featured": True,
                "short": "Lightweight linen with an adjustable wrap tie.",
                "description": "Made from 100% washed linen that softens with every wear.\n\nMachine wash cold, hang to dry. Model is 5'6\" and wears a size S.",
                "photos": 2,
            },
            {
                "name": "Silk Blend Midi Skirt",
                "price": "54.00",
                "stock": 5,
                "featured": False,
                "short": "A fluid midi skirt with an elastic waist.",
                "description": "Silk and viscose blend with a soft sheen. Fully lined.\n\nDry clean or hand wash cold.",
                "photos": 1,
            },
            {
                "name": "Everyday Cotton Blouse",
                "price": "36.00",
                "stock": 12,
                "featured": False,
                "short": "Crisp cotton poplin, relaxed fit.",
                "description": "Button front, rounded hem, wear tucked or loose.\n\nMachine wash warm.",
                "photos": 1,
            },
            {
                "name": "Summer Cardigan",
                "price": "42.00",
                "compare_at": "52.00",
                "stock": 3,
                "featured": True,
                "short": "Open-knit cotton cardigan for cool evenings.",
                "description": "A light layer that packs flat for travel.\n\nHand wash, dry flat.",
                "photos": 2,
            },
        ],
    },
    {
        "name": "Sauces",
        "slug": "sauces",
        "tagline": "Small-batch sauces made by hand",
        "description": "Cooked in small batches from family recipes. No artificial preservatives.",
        "colour": (200, 85, 61),
        "products": [
            {
                "name": "Smoky Chipotle Sauce",
                "price": "12.00",
                "stock": 24,
                "featured": False,
                "short": "Medium heat with a deep, smoky flavour. 8 oz bottle.",
                "description": "Ingredients: tomatoes, chipotle peppers, onion, garlic, apple cider vinegar, brown sugar, salt, spices.\n\nRefrigerate after opening.",
                "photos": 1,
            },
            {
                "name": "Mango Habanero Hot Sauce",
                "price": "13.00",
                "stock": 18,
                "featured": False,
                "short": "Sweet mango, serious habanero heat. 5 oz bottle.",
                "description": "Ingredients: mango, habanero peppers, carrot, lime juice, vinegar, salt.\n\nRefrigerate after opening.",
                "photos": 1,
            },
            {
                "name": "Garlic Chili Crisp",
                "price": "14.00",
                "stock": 10,
                "featured": True,
                "short": "Crunchy garlic and chili in aromatic oil. 6 oz jar.",
                "description": "Spoon over eggs, noodles, rice or pizza.\n\nIngredients: sunflower oil, garlic, chili flakes, shallots, sesame seeds, salt.",
                "photos": 2,
            },
            {
                "name": "Tamarind Chutney",
                "price": "11.00",
                "stock": 2,
                "featured": False,
                "short": "Tangy-sweet tamarind with warm spices. 8 oz jar.",
                "description": "A classic dip for snacks, or a glaze for roasted vegetables.\n\nIngredients: tamarind, jaggery, dates, cumin, ginger, chili, salt.",
                "photos": 1,
            },
        ],
    },
    {
        "name": "Jewelry",
        "slug": "jewelry",
        "tagline": "Small pieces with a lot of shine",
        "description": "Handpicked earrings, pendants and rings for everyday wear and gifting.",
        "colour": (176, 141, 87),
        "products": [
            {
                "name": "Gold-Tone Hoop Earrings",
                "price": "24.00",
                "stock": 15,
                "featured": True,
                "short": "Lightweight 30 mm hoops, nickel-free.",
                "description": "18k gold-plated brass. Hypoallergenic posts.\n\nArrives in a gift pouch.",
                "photos": 1,
            },
            {
                "name": "Pearl Drop Pendant",
                "price": "32.00",
                "stock": 6,
                "featured": False,
                "short": "Freshwater pearl on a fine 18 in chain.",
                "description": "Each pearl is unique, so shape and lustre vary slightly.\n\nArrives in a gift box.",
                "photos": 2,
            },
            {
                "name": "Beaded Stretch Bracelet",
                "price": "18.00",
                "stock": 0,
                "featured": False,
                "short": "Glass seed beads on a strong stretch cord.",
                "description": "One size fits most wrists. Stack a few together.",
                "photos": 1,
            },
            {
                "name": "Stacking Ring Set",
                "price": "22.00",
                "stock": 9,
                "featured": False,
                "short": "Three slim rings to wear together or apart.",
                "description": "Gold-plated stainless steel, tarnish resistant.\n\nAvailable in US sizes 6, 7 and 8 (sizes are added in Phase 2).",
                "photos": 1,
            },
        ],
    },
]

SAMPLE_SITE_SETTINGS = {
    "store_name": "Sample Store",
    "announcement": "Prototype store: payments are in test mode",
}


def _load_font(size: int) -> ImageFont.ImageFont:
    """Pillow's bundled font (scalable since Pillow 10.1), so it works on any OS."""
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # very old Pillow: fixed-size bitmap font
        return ImageFont.load_default()


def make_placeholder_image(
    title: str, colour: tuple[int, int, int], size=(1200, 1500), label: str = ""
) -> ContentFile:
    """
    Draw a soft vertical gradient in `colour` with the title centred on it,
    and return it as an in-memory JPEG ready to assign to an ImageField.
    """
    width, height = size
    image = Image.new("RGB", size)
    draw = ImageDraw.Draw(image)

    # Vertical gradient: from a light tint of the colour (top) to the colour (bottom).
    # Drawn as 1 px horizontal lines, once per row.
    top = tuple(int(c + (255 - c) * 0.55) for c in colour)
    for y in range(height):
        t = y / (height - 1)
        row = tuple(int(top[i] * (1 - t) + colour[i] * t) for i in range(3))
        draw.line([(0, y), (width, y)], fill=row)

    # A simple circle "product" silhouette in the middle.
    radius = width // 4
    cx, cy = width // 2, int(height * 0.42)
    draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=None, outline="white", width=6)

    # Title text, wrapped onto up to 3 lines, centred under the circle.
    font = _load_font(size=max(40, width // 16))
    words, lines, current = title.split(), [], ""
    for word in words:
        trial = f"{current} {word}".strip()
        if draw.textlength(trial, font=font) > width * 0.8 and current:
            lines.append(current)
            current = word
        else:
            current = trial
    lines.append(current)
    y = cy + radius + 60
    for line in lines[:3]:
        draw.text((width / 2, y), line, font=font, fill="white", anchor="ma")
        y += int(font.size * 1.25) if hasattr(font, "size") else 50

    if label:
        small = _load_font(size=max(24, width // 34))
        draw.text((width / 2, height - 80), label, font=small, fill="white", anchor="ma")

    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=88)
    filename = f"{title.lower().replace(' ', '-')}.jpg"
    return ContentFile(buffer.getvalue(), name=filename)


class Command(BaseCommand):
    help = "Load sample collections and products (with generated photos) for trying out the store."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete the sample collections and products first, then load them again.",
        )

    # transaction.atomic: if anything fails halfway, nothing is saved, so you
    # never end up with half a catalog.
    @transaction.atomic
    def handle(self, *args, **options):
        from django.utils.text import slugify

        if options["reset"]:
            self._reset(slugify)

        site = SiteSettings.load()
        for field, value in SAMPLE_SITE_SETTINGS.items():
            setattr(site, field, value)
        site.save()

        created_products = 0
        for sort_order, cat in enumerate(SAMPLE_CATALOG):
            category, created = Category.objects.get_or_create(
                slug=cat["slug"],
                defaults={
                    "name": cat["name"],
                    "tagline": cat["tagline"],
                    "description": cat["description"],
                    "sort_order": sort_order,
                },
            )
            if created:
                category.image = make_placeholder_image(cat["name"], cat["colour"], size=(1200, 900))
                category.save()
                self.stdout.write(f"  + collection {category.name}")

            for item in cat["products"]:
                slug = slugify(item["name"])
                if Product.objects.filter(slug=slug).exists():
                    continue
                product = Product.objects.create(
                    category=category,
                    name=item["name"],
                    slug=slug,
                    short_description=item["short"],
                    description=item["description"],
                    price=Decimal(item["price"]),
                    compare_at_price=Decimal(item["compare_at"]) if item.get("compare_at") else None,
                    stock=item["stock"],
                    is_featured=item["featured"],
                )
                for index in range(item["photos"]):
                    label = "Sample photo" if index == 0 else f"Sample photo {index + 1}"
                    # Slightly darker colour for extra photos, so the gallery visibly changes.
                    colour = tuple(max(0, c - 30 * index) for c in cat["colour"])
                    ProductImage.objects.create(
                        product=product,
                        image=make_placeholder_image(item["name"], colour, label=label),
                        alt_text=f"{item['name']}, sample photo {index + 1}",
                        sort_order=index,
                    )
                created_products += 1

        self.stdout.write(self.style.SUCCESS(f"Done: {created_products} sample product(s) added."))

    def _reset(self, slugify) -> None:
        product_slugs = [slugify(p["name"]) for cat in SAMPLE_CATALOG for p in cat["products"]]
        category_slugs = [cat["slug"] for cat in SAMPLE_CATALOG]
        # Deleting a product cascades to its ProductImage rows. Because a
        # post_delete receiver is connected (catalog/signals.py), Django's
        # deletion collector sends the signal for every image row, so the
        # photo files are removed from media/ too.
        deleted_products = Product.objects.filter(slug__in=product_slugs).count()
        Product.objects.filter(slug__in=product_slugs).delete()
        # Only delete sample collections that are now empty (yours stay put).
        deleted_categories = 0
        for category in Category.objects.filter(slug__in=category_slugs):
            if not category.products.exists():
                if category.image:
                    category.image.delete(save=False)
                category.delete()
                deleted_categories += 1
        self.stdout.write(
            f"Reset: removed {deleted_products} product(s) and {deleted_categories} collection(s)."
        )
