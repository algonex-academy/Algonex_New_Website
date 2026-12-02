from datetime import datetime
from zoneinfo import ZoneInfo
from django.db import transaction

IST = ZoneInfo("Asia/Kolkata")


def generate_permanent_student_id(batch_type) -> str:
    """Mint the next permanent Student ID: YY + BATCH_CODE + MM + 4-digit sequence.
    Sequence is scoped per (year, month, batch_type) and resets to 0001 each month.
    Concurrency-safe via a row lock on the StudentIdSequence counter row."""
    from .models import StudentIdSequence

    now = datetime.now(IST)
    year, month = now.year, now.month

    with transaction.atomic():
        seq, _ = StudentIdSequence.objects.select_for_update().get_or_create(
            year=year, month=month, batch_type=batch_type
        )
        seq.last_number += 1
        if seq.last_number > 9999:
            # ponytail: 4-digit sequence ceiling per TRD rule 12. Widen to 5 digits
            # and alert an administrator if a single batch type ever exceeds 9999
            # registrations in one calendar month.
            raise OverflowError(
                f"Student ID sequence for {batch_type.code} {year}-{month:02d} exceeded 9999."
            )
        seq.save(update_fields=["last_number"])

    return f"{year % 100:02d}{batch_type.code}{month:02d}{seq.last_number:04d}"


def get_or_assign_permanent_student_id(user, batch_type) -> str:
    """TRD rule: the Student ID uses the batch-type code from the student's FIRST
    successful registration. Later registrations reuse it instead of minting a new one."""
    from .models import StudentRegistration

    existing = (
        StudentRegistration.objects.filter(user=user)
        .exclude(student_id="")
        .exclude(student_id__isnull=True)
        .order_by("registration_date")
        .first()
    )
    if existing:
        return existing.student_id
    return generate_permanent_student_id(batch_type)
