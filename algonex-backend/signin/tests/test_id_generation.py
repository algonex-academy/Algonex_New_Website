from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo
from django.test import TestCase
from django.contrib.auth import get_user_model
from programs.models import BatchType
from signin.models import StudentRegistration, StudentIdSequence
from signin.id_generation import generate_permanent_student_id, get_or_assign_permanent_student_id

User = get_user_model()


class TestGeneratePermanentStudentId(TestCase):
    def setUp(self):
        self.spark = BatchType.objects.get(code="SPARK")
        self.crew = BatchType.objects.get(code="CREW")

    def test_format_and_monthly_reset(self):
        fake_now = datetime(2026, 12, 15, tzinfo=ZoneInfo("Asia/Kolkata"))
        with patch("signin.id_generation.datetime") as mock_dt:
            mock_dt.now.return_value = fake_now
            first = generate_permanent_student_id(self.spark)
            second = generate_permanent_student_id(self.spark)
        self.assertEqual(first, "26SPARK120001")
        self.assertEqual(second, "26SPARK120002")

    def test_sequence_independent_per_batch_type(self):
        fake_now = datetime(2026, 12, 1, tzinfo=ZoneInfo("Asia/Kolkata"))
        with patch("signin.id_generation.datetime") as mock_dt:
            mock_dt.now.return_value = fake_now
            spark_id = generate_permanent_student_id(self.spark)
            crew_id = generate_permanent_student_id(self.crew)
        self.assertEqual(spark_id, "26SPARK120001")
        self.assertEqual(crew_id, "26CREW120001")

    def test_overflow_raises(self):
        StudentIdSequence.objects.create(year=2026, month=12, batch_type=self.spark, last_number=9999)
        fake_now = datetime(2026, 12, 1, tzinfo=ZoneInfo("Asia/Kolkata"))
        with patch("signin.id_generation.datetime") as mock_dt:
            mock_dt.now.return_value = fake_now
            with self.assertRaises(OverflowError):
                generate_permanent_student_id(self.spark)


class TestGetOrAssignPermanentStudentId(TestCase):
    def test_existing_student_reuses_permanent_id(self):
        user = User.objects.create_user(email="reuse@example.com", password=None, first_name="A", last_name="B")
        spark = BatchType.objects.get(code="SPARK")
        crew = BatchType.objects.get(code="CREW")
        StudentRegistration.objects.create(user=user, student_id="26SPARK120001", batch_type_ref=spark)
        reused = get_or_assign_permanent_student_id(user, crew)
        self.assertEqual(reused, "26SPARK120001")

    def test_new_student_gets_freshly_minted_id(self):
        user = User.objects.create_user(email="fresh@example.com", password=None, first_name="C", last_name="D")
        crew = BatchType.objects.get(code="CREW")
        minted = get_or_assign_permanent_student_id(user, crew)
        self.assertIn("CREW", minted)
        self.assertEqual(len(minted), 2 + len("CREW") + 2 + 4)
