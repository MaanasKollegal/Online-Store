"""
Helpers for uploaded photos.

Why this module exists
----------------------
Photos taken on a phone are typically 4000x3000 px and 3-8 MB, and many are
stored *sideways* with an EXIF flag that says "rotate me when displaying".
Serving those files as-is makes pages slow (especially for shoppers abroad on
mobile data) and some browsers/apps show them rotated.

``optimize_uploaded_image()`` fixes this once, at upload time, so every page
afterwards serves a small, upright file:

    1. ImageOps.exif_transpose -> rotate the pixels so the photo is upright
    2. Image.thumbnail          -> shrink so the longest side <= STORE_IMAGE_MAX_PX
                                   (never enlarges small images)
    3. re-encode                -> JPEG quality 85 for photos, PNG when the image
                                   has transparency (e.g. a logo). Re-encoding also
                                   drops EXIF metadata such as the GPS location
                                   where the photo was taken.

``UploadTo`` decides *where* a file is stored (see its docstring).
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.core.files.base import ContentFile
from django.db.models.fields.files import FieldFile
from django.utils.deconstruct import deconstructible
from PIL import Image, ImageOps


@deconstructible
class UploadTo:
    """
    ``upload_to`` callable for ImageFields: stores files as
    ``<folder>/<random hex>.<ext>`` inside MEDIA_ROOT, e.g.
    ``products/9f1c0e2b4d...a1.jpg``.

    Random names (rather than the original "IMG_1234.jpg") avoid clashes when two
    photos share a name, and mean a replaced photo gets a new URL, so browsers
    never show a stale cached copy.

    ``@deconstructible`` lets Django's migration system serialize this object
    (migrations must be able to re-create the field definition).
    """

    def __init__(self, folder: str):
        self.folder = folder

    def __call__(self, instance, filename: str) -> str:
        extension = Path(filename).suffix.lower() or ".jpg"
        return f"{self.folder}/{uuid4().hex}{extension}"

    def __eq__(self, other) -> bool:  # needed so migrations detect "no change"
        return isinstance(other, UploadTo) and other.folder == self.folder


def _has_transparency(image: Image.Image) -> bool:
    """True if the image uses an alpha channel or a transparent palette colour."""
    if image.mode in ("RGBA", "LA"):
        return True
    return image.mode == "P" and "transparency" in image.info


def optimize_uploaded_image(field_file: FieldFile, max_px: int | None = None) -> bool:
    """
    Rotate, shrink and re-encode a *newly uploaded* image, in place.

    Call it from a model's ``save()`` *before* ``super().save()``. It only acts
    on files that have not been written to storage yet (``_committed`` is False),
    so re-saving a product without changing its photo does nothing.

    Returns True if the file was processed.
    """
    if not field_file or getattr(field_file, "_committed", True):
        return False

    max_px = max_px or settings.STORE_IMAGE_MAX_PX

    field_file.seek(0)
    with Image.open(field_file) as original:
        image = ImageOps.exif_transpose(original)  # returns an upright copy
        image.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)

        buffer = BytesIO()
        if _has_transparency(image):
            image.convert("RGBA").save(buffer, format="PNG", optimize=True)
            extension = ".png"
        else:
            image.convert("RGB").save(
                buffer, format="JPEG", quality=85, optimize=True, progressive=True
            )
            extension = ".jpg"

    # FieldFile.save() runs the field's upload_to (giving a fresh random name),
    # writes the bytes to storage and marks the file as committed. save=False
    # stops it from saving the model too; the caller's super().save() does that.
    new_name = Path(field_file.name).stem + extension
    field_file.save(new_name, ContentFile(buffer.getvalue()), save=False)
    return True
