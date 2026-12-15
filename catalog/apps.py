from django.apps import AppConfig


class CatalogConfig(AppConfig):
    """App registry entry for the catalog (listed in settings.INSTALLED_APPS)."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "catalog"
    verbose_name = "Store catalog"  # heading for this app's section in the admin

    def ready(self):
        # Importing the module registers its @receiver signal handlers.
        # Done here (not at module import time) so models are fully loaded first.
        from . import signals  # noqa: F401
