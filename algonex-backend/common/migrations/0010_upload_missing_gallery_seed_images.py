import os

from django.conf import settings
from django.core.files import File
from django.core.files.storage import default_storage
from django.db import migrations


def upload_missing_seed_images(apps, schema_editor):
    """
    seed_gallery used to copy files to local disk only, so on S3 the rows it
    created point at objects that were never uploaded. Upload the fixture for
    any Gallery row whose file is missing from storage.
    """
    Gallery = apps.get_model("common", "Gallery")
    seed_dir = os.path.join(settings.BASE_DIR, "fixtures", "gallery_seed")

    for item in Gallery.objects.exclude(image=""):
        name = item.image.name
        src = os.path.join(seed_dir, os.path.basename(name))
        if not os.path.isfile(src):
            continue
        try:
            if not default_storage.exists(name):
                with open(src, "rb") as f:
                    default_storage.save(name, File(f))
                print(f"  uploaded missing gallery image: {name}")
        except Exception as exc:
            # A repair must never block a deploy; report and move on.
            print(f"  could not repair gallery image {name}: {exc}")


class Migration(migrations.Migration):

    dependencies = [
        ("common", "0009_enable_rls_all_tables"),
    ]

    operations = [
        migrations.RunPython(upload_missing_seed_images, migrations.RunPython.noop),
    ]
