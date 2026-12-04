import pytest
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.test import override_settings

from common.models import Gallery

IN_MEMORY = {"default": {"BACKEND": "django.core.files.storage.InMemoryStorage"}}


@pytest.mark.django_db
@override_settings(STORAGES=IN_MEMORY)
def test_seed_gallery_saves_files_through_storage_backend():
    """Every seeded row's file must exist in the configured storage (S3 in prod)."""
    call_command("seed_gallery")

    assert Gallery.objects.exists()
    for item in Gallery.objects.all():
        assert default_storage.exists(item.image.name), item.image.name


@pytest.mark.django_db
@override_settings(STORAGES=IN_MEMORY)
def test_migration_uploads_seed_file_missing_from_storage():
    """Rows left behind by the old seed command get their file uploaded."""
    from importlib import import_module

    from django.apps import apps

    migration = import_module("common.migrations.0010_upload_missing_gallery_seed_images")
    seeded = Gallery.objects.create(image="uploads/IMG_20260530_125225.jpg")
    admin_upload = Gallery.objects.create(image="uploads/not-a-seed-file.jpg")

    migration.upload_missing_seed_images(apps, None)

    assert default_storage.exists(seeded.image.name)
    assert not default_storage.exists(admin_upload.image.name)
