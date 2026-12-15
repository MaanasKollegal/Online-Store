"""
Top-level URL routes for the whole site.

Django matches the incoming path against ``urlpatterns`` from top to bottom
and calls the first view that matches. Each app keeps its own ``urls.py``;
here we just mount them.

    /<ADMIN_URL>   -> Django admin (default: /admin/)
    /              -> catalog app (home, collections, products, search, about)
    /media/...     -> uploaded photos (development only, see below)
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.templatetags.static import static as static_url
from django.urls import include, path
from django.views.generic import RedirectView

urlpatterns = [
    path(settings.ADMIN_URL, admin.site.urls),
    # Browsers request /favicon.ico on every page that doesn't declare an icon
    # (e.g. the admin). Point them at our SVG icon instead of logging 404s.
    path("favicon.ico", RedirectView.as_view(url=static_url("img/favicon.svg"), permanent=True)),
    path("", include("catalog.urls")),
]

# In development (DEBUG=True) Django serves uploaded photos itself.
# On a live server this returns an empty list and the web server / storage
# service (e.g. Nginx, S3, Cloudflare R2) serves /media/ instead.
urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
