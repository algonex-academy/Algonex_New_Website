from django.test import TestCase
from django.contrib.auth import get_user_model
from signin.models import StudentRegistration, Payment
from signin.services import (
    register_step1, register_step2, register_step3, request_step1_otp, verify_step1_otp,
)
from signin.exceptions import (
    UserNotFound, TermsNotAgreed, ProgramRequired, VerificationRequired, InvalidOTP, InvalidFeeAmounts,
    RegistrationNotFound, PasswordRequired,
)
from programs.models import BatchType, CampusCrewRegistration
from courses.models import Course
from decimal import Decimal

User = get_user_model()


def _create_instructor():
    return User.objects.create_user(
        email="instructor@example.com", password="x", first_name="I", last_name="T", role="instructor"
    )


def _create_course(batch_type, **kwargs):
    defaults = {
        "name": "SPARK Batch 1",
        "description": "d",
        "duration": "3 months",
        "price": 0,
        "is_published": True,
        "instructor": _create_instructor(),
        "batch_type": batch_type,
    }
    defaults.update(kwargs)
    return Course.objects.create(**defaults)


class TestRegisterStep1(TestCase):
    def test_creates_new_user(self):
        result = register_step1(
            first_name="John", last_name="Doe", email="john@example.com", phone="9876543210",
        )
        self.assertTrue(result["is_new"])
        self.assertFalse(result["requires_verification"])
        self.assertTrue(result["requires_password_setup"])
        user = User.objects.get(email="john@example.com")
        self.assertEqual(user.first_name, "John")
        self.assertFalse(user.has_usable_password())

    def test_existing_user_without_registration_does_not_require_verification(self):
        User.objects.create_user(email="john@example.com", password=None, first_name="John", last_name="Doe")
        result = register_step1(
            first_name="John", last_name="Doe", email="john@example.com", phone="9876543210",
        )
        self.assertFalse(result["is_new"])
        self.assertFalse(result["requires_verification"])
        self.assertTrue(result["requires_password_setup"])

    def test_existing_user_with_registration_requires_verification(self):
        user = User.objects.create_user(email="john@example.com", password=None, first_name="John", last_name="Doe")
        StudentRegistration.objects.create(user=user, student_id="26CREW120001")
        result = register_step1(
            first_name="John", last_name="Doe", email="john@example.com", phone="9876543210",
        )
        self.assertFalse(result["is_new"])
        self.assertTrue(result["requires_verification"])
        self.assertTrue(result["requires_password_setup"])

    def test_existing_user_with_usable_password_does_not_require_password_setup(self):
        User.objects.create_user(email="john@example.com", password="ExistingPass123!", first_name="John", last_name="Doe")
        result = register_step1(
            first_name="John", last_name="Doe", email="john@example.com", phone="9876543210",
        )
        self.assertFalse(result["requires_password_setup"])

    def test_username_collision_handled(self):
        User.objects.create_user(email="john@gmail.com", password="pass123", first_name="John", last_name="G")
        result = register_step1(
            first_name="John", last_name="Yahoo", email="john@yahoo.com", phone="9876543210",
        )
        self.assertTrue(result["is_new"])
        user = User.objects.get(email="john@yahoo.com")
        self.assertNotEqual(user.username, "john")


class TestOTPVerification(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="otp@example.com", password=None, first_name="O", last_name="T")

    def test_round_trip_returns_verification_token(self):
        code = request_step1_otp(email="otp@example.com")
        token = verify_step1_otp(email="otp@example.com", otp_code=code)
        self.assertIsInstance(token, str)
        self.assertGreater(len(token), 10)

    def test_wrong_code_raises(self):
        request_step1_otp(email="otp@example.com")
        with self.assertRaises(InvalidOTP):
            verify_step1_otp(email="otp@example.com", otp_code="000000")

    def test_code_cannot_be_reused(self):
        code = request_step1_otp(email="otp@example.com")
        verify_step1_otp(email="otp@example.com", otp_code=code)
        with self.assertRaises(InvalidOTP):
            verify_step1_otp(email="otp@example.com", otp_code=code)


class TestRegisterStep2(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="john@example.com", password=None, first_name="John", last_name="Doe",
        )
        self.spark = BatchType.objects.get(code="SPARK")
        self.crew = BatchType.objects.get(code="CREW")

    def _payload(self, **overrides):
        payload = dict(
            email="john@example.com",
            dob="2000-01-01", parent_phone="9999999999",
            city="Hyderabad", college="JNTU", branch="CSE",
            degree_level="bachelors", graduation_year=2025, current_year="3rd year",
            batch_type_code="SPARK", why_join="Learn", terms_agreed=True,
        )
        payload.update(overrides)
        return payload

    def test_requires_program_when_batch_type_needs_one(self):
        with self.assertRaises(ProgramRequired):
            register_step2(**self._payload())

    def test_creates_draft_registration(self):
        course = _create_course(self.spark)
        result = register_step2(**self._payload(program_slug=course.slug))
        self.assertIn("registration_id", result)
        reg = StudentRegistration.objects.get(pk=result["registration_id"])
        self.assertEqual(reg.status, "Draft")
        self.assertEqual(reg.batch_type_ref, self.spark)
        self.assertEqual(reg.course, course)
        self.assertEqual(reg.college_name, "JNTU")

    def test_resubmitting_same_batch_type_resumes_draft_not_duplicates(self):
        course = _create_course(self.spark)
        result1 = register_step2(**self._payload(program_slug=course.slug))
        result2 = register_step2(**self._payload(program_slug=course.slug, city="Hyderabad (corrected)"))
        self.assertEqual(result1["registration_id"], result2["registration_id"])
        self.assertEqual(StudentRegistration.objects.filter(user=self.user).count(), 1)

    def test_no_program_needed_for_batch_type_without_one(self):
        result = register_step2(**self._payload(batch_type_code="CREW"))
        reg = StudentRegistration.objects.get(pk=result["registration_id"])
        self.assertIsNone(reg.course)
        self.assertEqual(reg.batch_type_ref, self.crew)

    def test_second_program_for_existing_student_requires_verification(self):
        course = _create_course(self.spark)
        StudentRegistration.objects.create(user=self.user, student_id="26CREW120001", status="Approved")
        with self.assertRaises(VerificationRequired):
            register_step2(**self._payload(program_slug=course.slug))

    def test_second_program_with_valid_token_succeeds(self):
        course = _create_course(self.spark)
        StudentRegistration.objects.create(user=self.user, student_id="26CREW120001", status="Approved")
        code = request_step1_otp(email="john@example.com")
        token = verify_step1_otp(email="john@example.com", otp_code=code)
        result = register_step2(**self._payload(program_slug=course.slug, verification_token=token))
        self.assertIn("registration_id", result)

    def test_nonexistent_email_raises(self):
        with self.assertRaises(UserNotFound):
            register_step2(**self._payload(email="nobody@example.com", batch_type_code="CREW"))

    def test_terms_not_agreed_raises(self):
        with self.assertRaises(TermsNotAgreed):
            register_step2(**self._payload(batch_type_code="CREW", terms_agreed=False))


class TestRegisterStep3(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="fee@example.com", password=None, first_name="Fee", last_name="Payer",
        )
        crew = BatchType.objects.get(code="CREW")
        result = register_step2(
            email="fee@example.com", dob="2000-01-01", parent_phone="9999999999",
            city="Hyderabad", college="JNTU", branch="CSE", current_year="3rd year",
            batch_type_code="CREW", why_join="Learn", terms_agreed=True,
        )
        self.registration_id = result["registration_id"]

    def test_fee_cannot_exceed_total(self):
        with self.assertRaises(InvalidFeeAmounts):
            register_step3(
                registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("5000"),
                registration_fee_paying=Decimal("9000"), consent_policy_version="2026.1",
            )

    def test_negative_amount_rejected(self):
        with self.assertRaises(InvalidFeeAmounts):
            register_step3(
                registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("-1"),
                registration_fee_paying=Decimal("0"), consent_policy_version="2026.1",
            )

    def test_free_registration_skips_payment_and_auto_approves(self):
        result = register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.1", password="SecurePass123!",
        )
        reg = StudentRegistration.objects.get(pk=self.registration_id)
        self.assertEqual(reg.status, "Approved")
        self.assertTrue(reg.student_id.endswith("CREW" + f"{reg.registration_date.month:02d}" + "0001"))
        self.assertFalse(Payment.objects.filter(student_registration=reg).exists())
        self.assertEqual(result["student_id"], reg.student_id)

    def test_paid_registration_creates_pending_payment(self):
        register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("10000"),
            registration_fee_paying=Decimal("2000"), consent_policy_version="2026.1", password="SecurePass123!",
        )
        reg = StudentRegistration.objects.get(pk=self.registration_id)
        self.assertEqual(reg.status, "Pending")
        # Nothing is admin-verified yet, so the full total is still outstanding
        # (TRD: don't treat a student's declared amount as proof money was received).
        self.assertEqual(reg.balance_fee, Decimal("10000.00"))
        self.assertTrue(
            Payment.objects.filter(student_registration=reg, status="pending", amount=Decimal("2000")).exists()
        )

    def test_crew_completion_backfills_campus_crew_entry(self):
        register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.1", password="SecurePass123!",
        )
        reg = StudentRegistration.objects.get(pk=self.registration_id)
        self.assertTrue(CampusCrewRegistration.objects.filter(student_registration=reg).exists())

    def test_consent_recorded(self):
        register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.3", password="SecurePass123!",
        )
        reg = StudentRegistration.objects.get(pk=self.registration_id)
        self.assertIsNotNone(reg.consent_timestamp)
        self.assertEqual(reg.consent_policy_version, "2026.3")

    def test_password_required_for_first_time_identity(self):
        with self.assertRaises(PasswordRequired):
            register_step3(
                registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
                registration_fee_paying=Decimal("0"), consent_policy_version="2026.1",
            )
        self.user.refresh_from_db()
        self.assertFalse(self.user.has_usable_password())

    def test_password_actually_set_on_user(self):
        register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.1", password="SecurePass123!",
        )
        self.user.refresh_from_db()
        self.assertTrue(self.user.has_usable_password())
        self.assertTrue(self.user.check_password("SecurePass123!"))

    def test_password_not_required_when_already_set(self):
        """A returning student adding a second program already has a password from
        their first registration — step3 shouldn't ask again."""
        self.user.set_password("ExistingPass123!")
        self.user.save()
        result = register_step3(
            registration_id=self.registration_id, email="fee@example.com", total_amount=Decimal("0"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.1",
        )
        self.assertEqual(result["status"], "Approved")
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("ExistingPass123!"))

    def test_wrong_email_cannot_finalize_someone_elses_registration(self):
        """IDOR guard: registration_id is a bare sequential PK, so the caller must
        also prove they're the registration's own user via email."""
        with self.assertRaises(RegistrationNotFound):
            register_step3(
                registration_id=self.registration_id, email="attacker@example.com",
                total_amount=Decimal("0"), registration_fee_paying=Decimal("0"),
                consent_policy_version="2026.1",
            )
        reg = StudentRegistration.objects.get(pk=self.registration_id)
        self.assertEqual(reg.status, "Draft")
        self.assertIsNone(reg.student_id)

    def test_paid_program_cannot_be_finalized_as_free(self):
        """A program's real price is never client-trusted — total_amount=0 can't be
        used to skip payment review on a program that actually costs money."""
        spark = BatchType.objects.get(code="SPARK")
        course = _create_course(spark, price=Decimal("50000"))
        user = User.objects.create_user(
            email="paiduser@example.com", password=None, first_name="Paid", last_name="User",
        )
        result = register_step2(
            email="paiduser@example.com", dob="2000-01-01", parent_phone="9999999999",
            city="Hyderabad", college="JNTU", branch="CSE", current_year="3rd year",
            batch_type_code="SPARK", program_slug=course.slug, why_join="Learn", terms_agreed=True,
        )
        with self.assertRaises(InvalidFeeAmounts):
            register_step3(
                registration_id=result["registration_id"], email="paiduser@example.com",
                total_amount=Decimal("0"), registration_fee_paying=Decimal("0"),
                consent_policy_version="2026.1", password="SecurePass123!",
            )
        reg = StudentRegistration.objects.get(pk=result["registration_id"])
        self.assertEqual(reg.status, "Draft")
        self.assertIsNone(reg.student_id)
