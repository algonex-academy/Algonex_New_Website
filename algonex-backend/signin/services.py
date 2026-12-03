import random
from datetime import timedelta
from django.contrib.auth import get_user_model
from django.core import signing
from django.db import IntegrityError, transaction
from django.utils import timezone
from .models import StudentRegistration, Payment
from .exceptions import (
    UserNotFound, TermsNotAgreed, InvalidOTP, VerificationRequired, ProgramRequired, InvalidFeeAmounts,
    RegistrationNotFound, PasswordRequired,
)
from .id_generation import get_or_assign_permanent_student_id

User = get_user_model()

OTP_SALT = "registration-verification"
OTP_TTL_MINUTES = 10
TOKEN_TTL_SECONDS = 900


def register_step1(*, first_name, last_name, email, phone):
    """Create or find a user by email. No password is collected here — auth is separate (TRD §3)."""
    email = email.strip().lower()
    try:
        user = User.objects.get(email=email)
        return {
            "is_new": False,
            "requires_verification": user.student_registrations.exclude(status="Draft").exists(),
            "requires_password_setup": not user.has_usable_password(),
        }
    except User.DoesNotExist:
        pass

    username = email.split("@")[0]
    user = None
    for suffix in [""] + [str(i) for i in range(1, 100)]:
        candidate = f"{username}{suffix}"
        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=email,
                    password=None,
                    first_name=first_name,
                    last_name=last_name,
                    phone=phone,
                    username=candidate,
                )
            break
        except IntegrityError:
            continue

    if user is None:
        raise ValueError(f"Could not generate unique username for {email}")

    return {"is_new": True, "requires_verification": False, "requires_password_setup": True}


def request_step1_otp(*, email):
    """Send (or in tests, return) a 6-digit ownership-verification code."""
    from accounts.models import RegistrationVerificationOTP

    try:
        user = User.objects.get(email=email.strip().lower())
    except User.DoesNotExist:
        raise UserNotFound()

    code = f"{random.randint(0, 999999):06d}"
    RegistrationVerificationOTP.objects.create(
        user=user, otp_code=code, expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES)
    )
    # TODO: send `code` via the same mailer accounts.views uses for PasswordResetOTP,
    # once that flow is wired up for this purpose too (see plan's "out-of-plan follow-ups").
    return code


def verify_step1_otp(*, email, otp_code):
    from accounts.models import RegistrationVerificationOTP

    try:
        user = User.objects.get(email=email.strip().lower())
    except User.DoesNotExist:
        raise UserNotFound()

    otp = RegistrationVerificationOTP.objects.filter(
        user=user, otp_code=otp_code, is_used=False, expires_at__gte=timezone.now()
    ).order_by("-created_at").first()
    if not otp:
        raise InvalidOTP()
    otp.is_used = True
    otp.save(update_fields=["is_used"])
    return signing.dumps({"email": user.email}, salt=OTP_SALT)


def _check_verification_token(email, token):
    try:
        data = signing.loads(token, salt=OTP_SALT, max_age=TOKEN_TTL_SECONDS)
    except signing.BadSignature:
        raise VerificationRequired()
    if data.get("email") != email.strip().lower():
        raise VerificationRequired()


def register_step2(*, email, batch_type_code, terms_agreed, why_join, verification_token="", program_slug="", **profile_data):
    """Create or update a draft registration. Dynamic: a program is only required
    when the selected batch type needs one (TRD §4)."""
    if not terms_agreed:
        raise TermsNotAgreed()

    email = email.strip().lower()
    try:
        user = User.objects.get(email=email)
    except User.DoesNotExist:
        raise UserNotFound()

    from programs.models import BatchType
    try:
        batch_type = BatchType.objects.get(code=batch_type_code.upper(), is_active=True)
    except BatchType.DoesNotExist:
        raise ProgramRequired("Unknown or inactive batch type.")

    if user.student_registrations.exclude(status="Draft").exists():
        if not verification_token:
            raise VerificationRequired()
        _check_verification_token(email, verification_token)

    program = None
    if batch_type.requires_program:
        if not program_slug:
            raise ProgramRequired()
        from courses.models import Course
        program = Course.objects.filter(slug=program_slug, is_published=True, batch_type=batch_type).first()
        if not program:
            raise ProgramRequired()

    if "college" in profile_data:
        profile_data["college_name"] = profile_data.pop("college")

    profile_data.update(
        course=program,
        batch_type_ref=batch_type,
        why_join=why_join,
        terms_agreed=terms_agreed,
    )

    reg, _ = StudentRegistration.objects.update_or_create(
        user=user, batch_type_ref=batch_type, status="Draft", defaults=profile_data,
    )
    return {
        "registration_id": reg.id,
        "requires_fee_step": bool(program and program.price),
        "requires_password_setup": not user.has_usable_password(),
    }


def register_step3(
    *, registration_id, email, total_amount, registration_fee_paying, consent_policy_version, password=""
):
    if total_amount < 0 or registration_fee_paying < 0:
        raise InvalidFeeAmounts("Amounts cannot be negative.")
    if registration_fee_paying > total_amount:
        raise InvalidFeeAmounts("Registration fee paying cannot exceed the total amount.")

    email = email.strip().lower()

    with transaction.atomic():
        try:
            # select_for_update + re-check status inside the lock: without this, two
            # concurrent submits for the same Draft (double-click, client retry) could
            # both pass the status check and each mint a different permanent Student ID.
            #
            # No select_related here: user/batch_type_ref/course are all nullable FKs,
            # and PostgreSQL rejects SELECT ... FOR UPDATE combined with a LEFT OUTER
            # JOIN on the nullable side ("FOR UPDATE cannot be applied to the nullable
            # side of an outer join") — SQLite doesn't enforce this, so it only ever
            # surfaced against real Postgres. The related objects below are fetched
            # with their own plain (non-locking) queries instead, still inside this
            # same transaction.
            reg = StudentRegistration.objects.select_for_update().get(pk=registration_id, status="Draft")
        except StudentRegistration.DoesNotExist:
            raise RegistrationNotFound()

        # registration_id is a bare sequential PK — without this check, anyone could
        # finalize another user's Draft registration (IDOR): mint their Student ID,
        # record consent they never gave, and set arbitrary fee amounts. Same error
        # as "not found" either way, so this doesn't become an email-enumeration oracle.
        if reg.user.email != email:
            raise RegistrationNotFound()

        # First-time identities must leave registration with a usable password (no
        # separate account-creation step exists yet). Returning identities already
        # have one from their first registration — don't ask again.
        if not reg.user.has_usable_password():
            if not password:
                raise PasswordRequired()
            reg.user.set_password(password)
            reg.user.save(update_fields=["password"])

        # A program's real price is never client-trusted: otherwise anyone could claim
        # total_amount=0 on a paid program to skip payment review and get auto-approved.
        program_price = reg.course.price if reg.course_id else 0
        if program_price and total_amount <= 0:
            raise InvalidFeeAmounts("This program has a fee — total amount must be greater than zero.")

        reg.student_id = get_or_assign_permanent_student_id(reg.user, reg.batch_type_ref)
        reg.total_fee = total_amount
        reg.consent_timestamp = timezone.now()
        reg.consent_policy_version = consent_policy_version

        if total_amount == 0:
            # Nothing to verify — no Payment record needed.
            reg.paid_fee = 0
            reg.balance_fee = 0
            reg.status = "Approved"
            reg.save()
        else:
            # Declared balance is for admin display only. Payment.save()'s existing
            # hook recalculates paid_fee/balance_fee from admin-APPROVED payments as
            # soon as the Payment below is created — the full total stays outstanding
            # until an admin verifies it (TRD: a declared amount is not proof of payment).
            reg.status = "Pending"
            reg.save()
            Payment.objects.create(
                student_registration=reg, amount=registration_fee_paying,
                status="pending", remarks="Initial registration payment.",
            )

        if reg.batch_type_ref.code == "CREW":
            from programs.models import CampusCrewRegistration
            CampusCrewRegistration.objects.get_or_create(
                student_registration=reg,
                defaults={
                    "registration_type": "student",
                    "full_name": reg.full_name,
                    "email": reg.email,
                    "phone": reg.phone,
                    "college_name": reg.college_name,
                    "department": reg.branch,
                    "status": "reviewed",
                },
            )

    return {"student_id": reg.student_id, "status": reg.status}
