from django.test import TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from programs.models import BatchType
from courses.models import Course
from signin.models import StudentRegistration, Payment


User = get_user_model()

STEP2_REQUIRED_FIELDS = {"dob": "2000-01-01", "parent_phone": "9999999999", "current_year": "3rd year"}


class TestRegisterStep1View(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_creates_new_user(self):
        response = self.client.post("/api/v1/register/step1/", {
            "first_name": "John",
            "last_name": "Doe",
            "email": "john@example.com",
            "phone": "9876543210",
        })
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["data"]["is_new"])
        self.assertTrue(data["data"]["requires_password_setup"])

    def test_existing_user_with_prior_registration_requires_verification(self):
        user = User.objects.create_user(email="john@example.com", password=None, first_name="John", last_name="Doe")
        StudentRegistration.objects.create(user=user, student_id="26CREW120001")
        response = self.client.post("/api/v1/register/step1/", {
            "first_name": "John",
            "last_name": "Doe",
            "email": "john@example.com",
            "phone": "9876543210",
        })
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        self.assertFalse(data["is_new"])
        self.assertTrue(data["requires_verification"])

    def test_invalid_email_rejected(self):
        response = self.client.post("/api/v1/register/step1/", {
            "first_name": "John",
            "last_name": "Doe",
            "email": "not-an-email",
            "phone": "9876543210",
        })
        self.assertEqual(response.status_code, 400)

    def test_no_password_field_accepted_in_schema(self):
        response = self.client.post("/api/v1/register/step1/", {
            "first_name": "John", "last_name": "Doe", "email": "nopass@example.com",
            "phone": "9876543210", "password": "should-be-ignored",
        })
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="nopass@example.com")
        self.assertFalse(user.has_usable_password())


class TestOTPViews(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="otp@example.com", password=None, first_name="O", last_name="T")

    def test_request_then_verify(self):
        response = self.client.post("/api/v1/register/request-otp/", {"email": "otp@example.com"})
        self.assertEqual(response.status_code, 200)

        from accounts.models import RegistrationVerificationOTP
        otp = RegistrationVerificationOTP.objects.filter(user=self.user).latest("created_at")

        response = self.client.post(
            "/api/v1/register/verify-otp/", {"email": "otp@example.com", "otp_code": otp.otp_code}
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("verification_token", response.json()["data"])

    def test_wrong_code_rejected(self):
        self.client.post("/api/v1/register/request-otp/", {"email": "otp@example.com"})
        response = self.client.post(
            "/api/v1/register/verify-otp/", {"email": "otp@example.com", "otp_code": "000000"}
        )
        self.assertEqual(response.status_code, 400)


class TestRegisterStep2View(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="john@example.com", password=None,
            first_name="John", last_name="Doe",
        )
        self.spark = BatchType.objects.get(code="SPARK")

    def _course(self):
        instructor = User.objects.create_user(
            email="instructor2@example.com", password="x", first_name="I", last_name="T", role="instructor"
        )
        return Course.objects.create(
            name="SPARK Batch", description="d", duration="3 months", price=0,
            is_published=True, instructor=instructor, batch_type=self.spark,
        )

    def test_creates_draft_registration(self):
        course = self._course()
        response = self.client.post("/api/v1/register/step2/", {
            **STEP2_REQUIRED_FIELDS,
            "email": "john@example.com",
            "city": "Hyderabad",
            "college": "JNTU",
            "branch": "CSE",
            "degree_level": "bachelors",
            "graduation_year": 2025,
            "batch_type_code": "SPARK",
            "program_slug": course.slug,
            "why_join": "Learn",
            "terms_agreed": True,
        })
        self.assertEqual(response.status_code, 200)
        self.assertIn("registration_id", response.json()["data"])

    def test_nonexistent_email_returns_404(self):
        response = self.client.post("/api/v1/register/step2/", {
            **STEP2_REQUIRED_FIELDS,
            "email": "nobody@example.com",
            "city": "City",
            "college": "College", "branch": "Branch",
            "degree_level": "bachelors", "graduation_year": 2025,
            "batch_type_code": "CREW",
            "why_join": "Learn",
            "terms_agreed": True,
        })
        self.assertEqual(response.status_code, 404)

    def test_terms_not_agreed_returns_400(self):
        response = self.client.post("/api/v1/register/step2/", {
            **STEP2_REQUIRED_FIELDS,
            "email": "john@example.com",
            "city": "City",
            "college": "College", "branch": "Branch",
            "degree_level": "bachelors", "graduation_year": 2025,
            "batch_type_code": "CREW",
            "why_join": "Learn",
            "terms_agreed": False,
        })
        self.assertEqual(response.status_code, 400)

    def test_batch_type_needing_no_program_skips_requirement(self):
        response = self.client.post("/api/v1/register/step2/", {
            **STEP2_REQUIRED_FIELDS,
            "email": "john@example.com",
            "city": "Hyderabad",
            "college": "JNTU", "branch": "CSE",
            "batch_type_code": "CREW",
            "why_join": "Learn",
            "terms_agreed": True,
        })
        self.assertEqual(response.status_code, 200)


class TestRegisterStep3View(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="fee@example.com", password=None, first_name="Fee", last_name="Payer",
        )
        response = self.client.post("/api/v1/register/step2/", {
            **STEP2_REQUIRED_FIELDS,
            "email": "fee@example.com", "city": "Hyderabad", "college": "JNTU", "branch": "CSE",
            "batch_type_code": "CREW", "why_join": "Learn", "terms_agreed": True,
        })
        self.registration_id = response.json()["data"]["registration_id"]

    def test_free_registration_returns_student_id(self):
        response = self.client.post("/api/v1/register/step3/", {
            "registration_id": self.registration_id,
            "email": "fee@example.com",
            "total_amount": "0",
            "registration_fee_paying": "0",
            "consent_policy_version": "2026.1",
            "password": "SecurePass123!",
            "confirm_password": "SecurePass123!",
        })
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        self.assertEqual(data["status"], "Approved")
        self.assertTrue(data["student_id"])

    def test_password_required_for_first_time_registration(self):
        response = self.client.post("/api/v1/register/step3/", {
            "registration_id": self.registration_id,
            "email": "fee@example.com",
            "total_amount": "0",
            "registration_fee_paying": "0",
            "consent_policy_version": "2026.1",
        })
        self.assertEqual(response.status_code, 400)

    def test_mismatched_passwords_rejected(self):
        response = self.client.post("/api/v1/register/step3/", {
            "registration_id": self.registration_id,
            "email": "fee@example.com",
            "total_amount": "0",
            "registration_fee_paying": "0",
            "consent_policy_version": "2026.1",
            "password": "SecurePass123!",
            "confirm_password": "DifferentPass456!",
        })
        self.assertEqual(response.status_code, 400)

    def test_fee_exceeding_total_rejected(self):
        response = self.client.post("/api/v1/register/step3/", {
            "registration_id": self.registration_id,
            "email": "fee@example.com",
            "total_amount": "1000",
            "registration_fee_paying": "5000",
            "consent_policy_version": "2026.1",
        })
        self.assertEqual(response.status_code, 400)

    def test_wrong_email_rejected(self):
        response = self.client.post("/api/v1/register/step3/", {
            "registration_id": self.registration_id,
            "email": "someone-else@example.com",
            "total_amount": "0",
            "registration_fee_paying": "0",
            "consent_policy_version": "2026.1",
        })
        self.assertEqual(response.status_code, 404)


class TestStudentRegisterView(TestCase):
    def setUp(self):
        self.client = APIClient()
        import unittest.mock as mock
        self.patchers = [
            mock.patch("signin.views.create_id_card", return_value="dummy_card.png"),
            mock.patch("signin.views.create_invoice", return_value="dummy_invoice.png"),
            mock.patch("signin.views.send_confirmation_email", return_value=True),
        ]
        for patcher in self.patchers:
            patcher.start()

    def tearDown(self):
        for patcher in self.patchers:
            patcher.stop()

    def test_student_register_creates_user_and_payment(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        photo = SimpleUploadedFile("student.jpg", b"dummycontent", content_type="image/jpeg")

        response = self.client.post("/api/v1/register/", {
            "fullName": "Alice Smith",
            "email": "alice@example.com",
            "phone": "9998887776",
            "dob": "2000-01-01",
            "gender": "Female",
            "city": "Bangalore",
            "state": "Karnataka",
            "collegeName": "PESIT",
            "branch": "ISE",
            "currentYear": "4th Year",
            "courseSelected": "Java Full Stack",
            "batchType": "Regular",
            "joiningDate": "2026-07-01",
            "totalFee": 12000,
            "paidFee": 4000,
            "balanceFee": 8000,
            "upiTransactionId": "UPI998877",
            "photo": photo,
            "password": "securepassword123"
        }, format="multipart")

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["success"])
        self.assertIsNotNone(data["student_id"])

        self.assertTrue(User.objects.filter(email="alice@example.com").exists())
        user = User.objects.get(email="alice@example.com")
        self.assertEqual(user.first_name, "Alice")
        self.assertEqual(user.last_name, "Smith")

        self.assertTrue(StudentRegistration.objects.filter(user=user).exists())
        reg = StudentRegistration.objects.get(user=user)
        self.assertEqual(reg.college_name, "PESIT")
        self.assertEqual(reg.course_selected, "Java Full Stack")

        self.assertEqual(reg.payments.count(), 1)
        payment = reg.payments.first()
        self.assertEqual(payment.amount, 4000)
        self.assertEqual(payment.status, "pending")
        self.assertEqual(payment.upi_transaction_id, "UPI998877")


class TestPaymentViews(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="student@example.com", password="password123",
            first_name="Bob", last_name="Builder",
        )
        self.client.force_authenticate(user=self.user)
        self.registration = StudentRegistration.objects.create(
            user=self.user,
            student_id="ALG12345",
            course_selected="Python Full Stack",
            total_fee=15000,
            paid_fee=5000,
            balance_fee=10000,
        )
        Payment.objects.create(
            student_registration=self.registration,
            amount=5000,
            upi_transaction_id="TXN111",
            status="approved"
        )

    def test_payment_summary(self):
        response = self.client.get("/api/v1/payments/summary/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["student_id"], "ALG12345")
        self.assertEqual(float(data["total_fee"]), 15000.0)
        self.assertEqual(float(data["paid_fee"]), 5000.0)
        self.assertEqual(float(data["balance_fee"]), 10000.0)
        self.assertEqual(len(data["payments"]), 1)
        self.assertEqual(data["payments"][0]["upi_transaction_id"], "TXN111")

    def test_submit_payment(self):
        response = self.client.post("/api/v1/payments/pay/", {
            "amount": 3000,
            "upiTransactionId": "TXN222",
            "remarks": "Second installment"
        })
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["success"])
        self.assertEqual(data["payment"]["upi_transaction_id"], "TXN222")
        self.assertEqual(data["payment"]["status"], "pending")

        self.assertEqual(self.registration.payments.count(), 2)
        payment2 = Payment.objects.get(upi_transaction_id="TXN222")
        self.assertEqual(payment2.amount, 3000)
        self.assertEqual(payment2.status, "pending")

        self.registration.refresh_from_db()
        self.assertEqual(self.registration.paid_fee, 5000)

        payment2.status = "approved"
        payment2.save()
        self.registration.refresh_from_db()
        self.assertEqual(self.registration.paid_fee, 8000)
        self.assertEqual(self.registration.balance_fee, 7000)


class TestVerifyCrueIdView(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="crue_user@example.com",
            password="password123",
            first_name="Alice",
            last_name="Smith",
            phone="9876543210"
        )
        self.registration = StudentRegistration.objects.create(
            user=self.user,
            student_id="P26I0014",
            crue_id="ACC260001",
            college_name="Algonex Institute",
            branch="Computer Science",
            current_year="3rd Year",
            course_selected="Full Stack Engineering",
            status="Approved"
        )

    def test_verify_valid_approved_crue_id(self):
        response = self.client.get("/api/v1/verify-crue-id/?crue_id=ACC260001")
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        self.assertEqual(data["crue_id"], "ACC260001")
        self.assertEqual(data["student_id"], "P26I0014")
        self.assertEqual(data["full_name"], "Alice Smith")
        self.assertEqual(data["email"], "crue_user@example.com")
        self.assertEqual(data["college_name"], "Algonex Institute")

    def test_verify_invalid_crue_id(self):
        response = self.client.get("/api/v1/verify-crue-id/?crue_id=INVALID999")
        self.assertEqual(response.status_code, 404)
        data = response.json()
        self.assertEqual(data["error"]["message"], "Incorrect CRUE ID")

    def test_verify_pending_crue_id_rejected(self):
        self.registration.status = "Pending"
        self.registration.save()
        response = self.client.get("/api/v1/verify-crue-id/?crue_id=ACC260001")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["message"], "Incorrect CRUE ID")
