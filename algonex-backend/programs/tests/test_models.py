from datetime import date, timedelta
from django.test import TestCase
from django.contrib.auth import get_user_model
from programs.models import Program, BatchType

User = get_user_model()


def _create_program(**kwargs):
    # Map convenience aliases to actual model fields if callers pass them
    if "title" in kwargs:
        kwargs.setdefault("name", kwargs.pop("title"))
    if "program_type" in kwargs:
        kwargs.setdefault("course_type", kwargs.pop("program_type"))

    defaults = {
        "name": "Test Fellowship",
        "description": "A test program",
        "course_type": "fellowship",
        "duration": "3 months",
        "price": 0,
        "location": "Hyderabad",
        "eligibility_criteria": "B.Tech students",
        "application_deadline": date.today() + timedelta(days=30),
        "start_date": date.today() + timedelta(days=60),
        "end_date": date.today() + timedelta(days=150),
        "capacity": 20,
        "is_published": True,
    }
    defaults.update(kwargs)
    return Program.objects.create(**defaults)


class TestProgramModel(TestCase):
    def test_str_representation(self):
        program = _create_program(name="AI Fellowship", course_type="fellowship")
        self.assertEqual(str(program), "AI Fellowship (Fellowship)")

    def test_slug_auto_generated(self):
        program = _create_program(name="ML Internship")
        self.assertEqual(program.slug, "ml-internship")

    def test_is_accepting_future_deadline(self):
        program = _create_program(application_deadline=date.today() + timedelta(days=10))
        self.assertTrue(program.is_accepting)

    def test_is_accepting_past_deadline(self):
        program = _create_program(application_deadline=date.today() - timedelta(days=1))
        self.assertFalse(program.is_accepting)

    def test_is_accepting_today_deadline(self):
        program = _create_program(application_deadline=date.today())
        self.assertTrue(program.is_accepting)

    def test_spots_left_no_registrations(self):
        program = _create_program(capacity=20)
        self.assertEqual(program.spots_left, 20)

    def test_registration_count_zero(self):
        program = _create_program()
        self.assertEqual(program.registration_count, 0)

    def test_ordering(self):
        p1 = _create_program(name="P1", is_featured=False, application_deadline=date.today() + timedelta(days=5))
        p2 = _create_program(name="P2", is_featured=True, application_deadline=date.today() + timedelta(days=10))
        programs = list(Program.objects.all())
        self.assertEqual(programs[0], p2)  # featured first


class TestBatchTypeModel(TestCase):
    def test_code_is_uppercased_on_save(self):
        bt = BatchType.objects.create(code="ztest", display_name="Z Test Type")
        bt.refresh_from_db()
        self.assertEqual(bt.code, "ZTEST")

    def test_code_is_unique(self):
        BatchType.objects.create(code="ZDUP", display_name="Z Dup")
        with self.assertRaises(Exception):
            BatchType.objects.create(code="ZDUP", display_name="Duplicate")

    def test_str_representation(self):
        bt = BatchType.objects.create(code="ZSTR", display_name="Z Str Type")
        self.assertEqual(str(bt), "Z Str Type")

    def test_seed_data_present(self):
        codes = set(BatchType.objects.values_list("code", flat=True))
        self.assertTrue(
            {"SPARK", "CREW", "ELITE", "INTERN", "FELLOW", "PLACEMENT", "APPRENTICE", "RETURN"}.issubset(codes)
        )
