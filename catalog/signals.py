"""
Signal handlers: code that runs automatically when certain model events happen.

Django never deletes uploaded files on its own: deleting a ProductImage row
leaves the .jpg in media/products/ forever. These handlers remove the file
when its row is deleted, so the media folder doesn't fill up with orphans.

The delete runs in ``transaction.on_commit`` so that if the database
transaction is rolled back (e.g. an error halfway through a bulk delete in the
admin), the file is kept, matching the row that still exists.

Connected in CatalogConfig.ready() (apps.py).
"""

from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from .models import ProductImage


@receiver(post_delete, sender=ProductImage)
def delete_product_image_file(sender, instance: ProductImage, **kwargs):
    if not instance.image:
        return
    storage, name = instance.image.storage, instance.image.name
    transaction.on_commit(lambda: storage.delete(name))
