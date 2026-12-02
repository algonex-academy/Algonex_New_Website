from django.db import migrations

SEED = [
    ("SPARK", "ALGONEX-SPARK", True),
    ("CREW", "Campus Crew", False),
    ("ELITE", "ELITE", True),
    ("INTERN", "Internship", True),
    ("FELLOW", "Fellowship", True),
    ("PLACEMENT", "Placement", False),
    ("APPRENTICE", "Apprenticeship", True),
    ("RETURN", "Return from Returnship", True),
]


def seed_batch_types(apps, schema_editor):
    BatchType = apps.get_model("programs", "BatchType")
    for order, (code, name, requires_program) in enumerate(SEED):
        BatchType.objects.get_or_create(
            code=code,
            defaults={"display_name": name, "requires_program": requires_program, "order": order},
        )


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("programs", "0005_batchtype"),
    ]

    operations = [
        migrations.RunPython(seed_batch_types, noop),
    ]
