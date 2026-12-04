from datetime import date, timedelta
from django.test import TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from programs.models import Program, BatchType

User = get_user_model()


class TestBatchTypeListView(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_lists_only_active_public_batch_types(self):
        BatchType.objects.create(code="ZHIDDEN", display_name="Hidden", is_public=False)
        BatchType.objects.create(code="ZINACTIVE", display_name="Inactive", is_active=False)
        response = self.client.get("/api/v1/programs/batch-types/")
        self.assertEqual(response.status_code, 200)
        codes = {row["code"] for row in response.json()}
        self.assertIn("SPARK", codes)
        self.assertIn("CREW", codes)
        self.assertNotIn("ZHIDDEN", codes)
        self.assertNotIn("ZINACTIVE", codes)


def _create_program(**kwargs):
    # Map convenience aliases to actual model fields if callers pass them
    if "title" in kwargs:
        kwargs.setdefault("name", kwargs.pop("title"))
    if "program_type" in kwargs:
        kwargs.setdefault("course_type", kwargs.pop("program_type"))

    defaults = {
        "name": "Test Program",
        "description": "Desc",
        "course_type": "fellowship",
        "duration": "3 months",
        "price": 0,
        "location": "Hyderabad",
        "eligibility_criteria": "Open",
        "application_deadline": date.today() + timedelta(days=30),
        "start_date": date.today() + timedelta(days=60),
        "end_date": date.today() + timedelta(days=150),
        "capacity": 20,
        "is_published": True,
    }
    defaults.update(kwargs)
    return Program.objects.create(**defaults)


class TestProgramListView(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_list_returns_published_only(self):
        _create_program(name="Published")
        _create_program(name="Draft", is_published=False)
        response = self.client.get("/api/v1/programs/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "success")
        results = data["data"]["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["title"], "Published")

    def test_filter_by_type(self):
        _create_program(name="Fellowship", course_type="fellowship")
        _create_program(name="Internship", course_type="internship")
        response = self.client.get("/api/v1/programs/?program_type=internship")
        results = response.json()["data"]["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["title"], "Internship")

    def test_list_query_count_does_not_scale_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        spark = BatchType.objects.get(code="SPARK")

        def list_queries(expected_rows):
            with CaptureQueriesContext(connection) as ctx:
                response = self.client.get("/api/v1/programs/")
            self.assertEqual(len(response.json()["data"]["results"]), expected_rows)
            return len(ctx)

        for i in range(3):
            _create_program(name=f"P{i}", batch_type=spark)
        small = list_queries(3)
        for i in range(3, 6):
            _create_program(name=f"P{i}", batch_type=spark)
        self.assertEqual(list_queries(6), small)


class TestProgramDetailView(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_retrieve_published(self):
        program = _create_program(name="Detail Test")
        response = self.client.get(f"/api/v1/programs/{program.slug}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["data"]["title"], "Detail Test")

    def test_retrieve_unpublished_returns_404(self):
        program = _create_program(name="Draft", is_published=False)
        response = self.client.get(f"/api/v1/programs/{program.slug}/")
        self.assertEqual(response.status_code, 404)


class TestProgramAdminViews(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="admin@test.com", password="pass123", role="admin"
        )
        self.student = User.objects.create_user(
            email="student@test.com", password="pass123", role="student"
        )
        self.client = APIClient()

    def test_create_requires_admin(self):
        self.client.force_authenticate(self.student)
        response = self.client.post("/api/v1/programs/", {
            "title": "New Program",
            "description": "Test",
            "program_type": "fellowship",
            "duration": "3 months",
            "location": "Online",
            "eligibility_criteria": "Open",
            "application_deadline": str(date.today() + timedelta(days=30)),
            "start_date": str(date.today() + timedelta(days=60)),
            "end_date": str(date.today() + timedelta(days=150)),
            "capacity": 10,
        })
        self.assertEqual(response.status_code, 403)

    def test_create_as_admin(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post("/api/v1/programs/", {
            "title": "Admin Program",
            "description": "Test",
            "program_type": "internship",
            "duration": "6 weeks",
            "location": "Remote",
            "eligibility_criteria": "B.Tech",
            "application_deadline": str(date.today() + timedelta(days=30)),
            "start_date": str(date.today() + timedelta(days=60)),
            "end_date": str(date.today() + timedelta(days=100)),
            "capacity": 15,
        })
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["data"]["title"], "Admin Program")

    def test_delete_as_admin(self):
        self.client.force_authenticate(self.admin)
        program = _create_program()
        response = self.client.delete(f"/api/v1/programs/{program.slug}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Program.objects.count(), 0)
