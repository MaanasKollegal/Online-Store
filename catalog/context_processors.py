"""
Template context processors.

A context processor is a function that receives the request and returns a dict
merged into the context of *every* template rendered with a request. We use one
so the base layout (header, menu, footer) always has the store's settings and
category menu, without every view having to pass them in.

Registered in settings.TEMPLATES["OPTIONS"]["context_processors"].
"""

from django.conf import settings
from django.http import HttpRequest

from .models import Category, SiteSettings


def store(request: HttpRequest) -> dict:
    return {
        # One small query each per page. Fine at this scale; could be cached
        # (django.core.cache) later if traffic grows.
        "site": SiteSettings.load(),
        "nav_categories": Category.objects.visible(),
        "store_currency": settings.STORE_CURRENCY,
    }
