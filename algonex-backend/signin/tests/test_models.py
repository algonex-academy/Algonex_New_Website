from django.test import TestCase
from django.contrib.auth import get_user_model
from signin.models import StudentRegistration, StudentIdSequence
from programs.models import BatchType

User = get_user_model()


class TestMultipleRegistrationsPerStudent(TestCase):
    def test_one_user_can_have_multiple_registrations(self):
        user = User.objects.create_user(
            email="multi@example.com", password=None, first_name="Multi", last_name="Student"
        )
        crew = BatchType.objects.get(code="CREW")
        elite = BatchType.objects.get(code="ELITE")
        reg1 = StudentRegistration.objects.create(user=user, student_id="26CREW120001", batch_type_ref=crew)
        reg2 = StudentRegistration.objects.create(user=user, student_id="26CREW120001", batch_type_ref=elite)
        self.assertEqual(StudentRegistration.objects.filter(user=user).count(), 2)
        self.assertEqual(reg1.student_id, reg2.student_id)

    def test_batch_type_ref_mirrors_into_legacy_batch_type_string(self):
        user = User.objects.create_user(
            email="mirror@example.com", password=None, first_name="M", last_name="R"
        )
        spark = BatchType.objects.get(code="SPARK")
        reg = StudentRegistration.objects.create(user=user, batch_type_ref=spark)
        self.assertEqual(reg.batch_type, "ALGONEX-SPARK")


class TestStudentIdSequence(TestCase):
    def test_unique_together_year_month_batch_type(self):
        spark = BatchType.objects.get(code="SPARK")
        StudentIdSequence.objects.create(year=2026, month=12, batch_type=spark, last_number=1)
        with self.assertRaises(Exception):
            StudentIdSequence.objects.create(year=2026, month=12, batch_type=spark, last_number=2)
