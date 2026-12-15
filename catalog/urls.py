"""
URL routes for the storefront (mounted at "/" in config/urls.py).

``app_name`` namespaces the route names, so templates and code refer to
"catalog:product" etc. via {% url %} / reverse() instead of hard-coding paths.
"""

from django.urls import path

from . import views

app_name = "catalog"

urlpatterns = [
    path("", views.HomeView.as_view(), name="home"),
    path("shop/<slug:slug>/", views.CategoryView.as_view(), name="category"),
    path("product/<slug:slug>/", views.ProductDetailView.as_view(), name="product"),
    path("search/", views.SearchView.as_view(), name="search"),
    path("about/", views.AboutView.as_view(), name="about"),
]
