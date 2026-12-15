"""
Storefront views: the pages shoppers see.

A *view* takes an HTTP request and returns a response (usually rendered HTML).
These are class-based views (CBVs) built on Django's generic views, which
already handle the boilerplate (look up the object, 404 if missing, paginate,
render the template). We only override what is specific to the store.

    HomeView            /                      hero, collections, featured products
    CategoryView        /shop/<slug>/          one collection's products, sortable, paginated
    ProductDetailView   /product/<slug>/       one product: photos, price, stock, description
    SearchView          /search/?q=...         simple text search over visible products
    AboutView           /about/                the About text from Site settings

Rule enforced everywhere: shoppers only ever see products from
``Product.objects.available()`` (product visible AND its collection visible).
"""

from django.conf import settings
from django.db.models import Q, QuerySet
from django.shortcuts import get_object_or_404
from django.views.generic import DetailView, ListView, TemplateView

from .models import Category, Product

# Sort options offered on collection and search pages.
# key in the URL (?sort=...) -> (label shown in the dropdown, ORM order_by fields)
SORT_OPTIONS: dict[str, tuple[str, list[str]]] = {
    "newest": ("Newest", ["-created_at"]),
    "price-asc": ("Price: low to high", ["price", "name"]),
    "price-desc": ("Price: high to low", ["-price", "name"]),
    "name": ("Name: A to Z", ["name"]),
}
DEFAULT_SORT = "newest"


class SortableProductListMixin:
    """
    Shared by CategoryView and SearchView: reads ?sort= safely and paginates.

    The sort key is looked up in SORT_OPTIONS rather than passed straight to
    order_by(), so a visitor can't make the database sort by arbitrary fields.
    """

    paginate_by = settings.STORE_PRODUCTS_PER_PAGE

    def get_sort_key(self) -> str:
        key = self.request.GET.get("sort", DEFAULT_SORT)
        return key if key in SORT_OPTIONS else DEFAULT_SORT

    def sort(self, queryset: QuerySet) -> QuerySet:
        return queryset.order_by(*SORT_OPTIONS[self.get_sort_key()][1])

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["sort_options"] = [(key, label) for key, (label, _fields) in SORT_OPTIONS.items()]
        context["current_sort"] = self.get_sort_key()
        return context


class HomeView(TemplateView):
    template_name = "catalog/home.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        products = Product.objects.available().select_related("category").with_images()
        featured = list(products.featured()[:8])
        # If nothing is marked "featured" yet, show the newest products instead,
        # so the home page never looks empty.
        context["featured_products"] = featured or list(products[:8])
        context["featured_is_fallback"] = not featured
        context["categories"] = Category.objects.visible()
        return context


class CategoryView(SortableProductListMixin, ListView):
    template_name = "catalog/category.html"
    context_object_name = "products"

    def get_queryset(self) -> QuerySet:
        # 404 if the slug doesn't exist OR the collection is hidden.
        self.category = get_object_or_404(Category.objects.visible(), slug=self.kwargs["slug"])
        products = Product.objects.available().filter(category=self.category).with_images()
        return self.sort(products)

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["category"] = self.category
        return context


class ProductDetailView(DetailView):
    template_name = "catalog/product_detail.html"
    context_object_name = "product"

    def get_queryset(self) -> QuerySet:
        # DetailView looks the product up by the <slug> in the URL within this
        # queryset, so hidden products 404 instead of being viewable by URL.
        return Product.objects.available().select_related("category").with_images()

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        product: Product = self.object
        context["images"] = list(product.images.all())  # uses the prefetched rows
        # "You may also like": up to 4 other visible products from the same collection.
        context["related_products"] = (
            Product.objects.available()
            .filter(category=product.category)
            .exclude(pk=product.pk)
            .with_images()[:4]
        )
        return context


class SearchView(SortableProductListMixin, ListView):
    """
    Case-insensitive search across name and descriptions.

    ``icontains`` becomes SQL ``LIKE '%term%'``: simple and fine for a catalog
    of hundreds of products. Thousands of products would call for SQLite FTS5
    or PostgreSQL full-text search instead.
    """

    template_name = "catalog/search.html"
    context_object_name = "products"

    def get_query(self) -> str:
        return self.request.GET.get("q", "").strip()[:100]  # cap length defensively

    def get_queryset(self) -> QuerySet:
        query = self.get_query()
        if not query:
            return Product.objects.none()
        products = (
            Product.objects.available()
            .filter(
                Q(name__icontains=query)
                | Q(short_description__icontains=query)
                | Q(description__icontains=query)
                | Q(category__name__icontains=query)
            )
            .select_related("category")
            .with_images()
        )
        return self.sort(products)

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["query"] = self.get_query()
        return context


class AboutView(TemplateView):
    template_name = "catalog/about.html"
