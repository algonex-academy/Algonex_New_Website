from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from django.contrib.auth import get_user_model
from courses.models import Course, Tag, Enrollment, Certificate

User = get_user_model()


class CourseAPITestMixin:
    """Shared setup for course API tests."""

    def setUp(self):
        self.client = APIClient()
        self.instructor = User.objects.create_user(
            email="instructor@test.com", password="pass123",
            first_name="Inst", last_name="Ructor", role="instructor",
        )
        self.student = User.objects.create_user(
            email="student@test.com", password="pass123",
            first_name="Stu", last_name="Dent", role="student",
        )
        self.admin = User.objects.create_user(
            email="admin@test.com", password="pass123",
            first_name="Ad", last_name="Min", role="admin",
        )
        # Create a published course with modules and topics
        self.course = Course.objects.create(
            instructor=self.instructor, name="Test Course",
            description="Test desc", duration="10 days",
            price="999.00", is_published=True, slug="test-course",
        )
        skill = Tag.objects.create(name="Python")
        self.course.skills.add(skill)
        self.course.curriculum = [{"title": "Module 1", "topics": [{"title": "Topic 1"}]}]
        self.course.save()

    def login_as(self, user):
        response = self.client.post("/api/v1/auth/login/", {
            "email": user.email, "password": "pass123",
        })
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")


class TestCourseListAPI(CourseAPITestMixin, TestCase):
    def test_list_published_courses(self):
        response = self.client.get("/api/v1/courses/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "success")
        self.assertEqual(len(response.data["data"]["results"]), 1)

    def test_unpublished_courses_not_listed(self):
        Course.objects.create(
            instructor=self.instructor, name="Draft", description="D",
            duration="5 days", price="500.00", is_published=False,
        )
        response = self.client.get("/api/v1/courses/")
        self.assertEqual(len(response.data["data"]["results"]), 1)

    def test_filter_by_level(self):
        response = self.client.get("/api/v1/courses/?level=beginner")
        self.assertEqual(response.status_code, 200)

    def test_filter_by_batch_type(self):
        from programs.models import BatchType
        spark = BatchType.objects.get(code="SPARK")
        self.course.batch_type = spark
        self.course.save()
        Course.objects.create(
            instructor=self.instructor, name="No Batch Type", description="D",
            duration="5 days", price="500.00", is_published=True,
        )

        response = self.client.get("/api/v1/courses/?batch_type=SPARK")
        self.assertEqual(response.status_code, 200)
        results = response.data["data"]["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["slug"], "test-course")
        self.assertEqual(results[0]["batch_type"], "SPARK")

    def test_list_query_count_does_not_scale_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        from programs.models import BatchType
        spark = BatchType.objects.get(code="SPARK")

        def add_courses(start):
            for i in range(start, start + 3):
                c = Course.objects.create(
                    instructor=self.instructor, name=f"C{i}", description="D",
                    duration="5 days", price="500.00", is_published=True, batch_type=spark,
                )
                c.media.create(image=f"https://example.com/{i}.jpg")

        def list_queries(expected_rows):
            with CaptureQueriesContext(connection) as ctx:
                response = self.client.get("/api/v1/courses/")
            self.assertEqual(len(response.data["data"]["results"]), expected_rows)
            return len(ctx)

        add_courses(0)
        small = list_queries(4)
        add_courses(3)
        self.assertEqual(list_queries(7), small)



@override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}})
class TestCourseListResponseCache(CourseAPITestMixin, TestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def tearDown(self):
        cache.clear()
        super().tearDown()

    def test_list_is_cached_and_identical_for_logged_in_user(self):
        first = self.client.get("/api/v1/courses/")
        self.assertEqual(first.status_code, 200)
        self.assertIn("max-age=300", first["Cache-Control"])

        with self.assertNumQueries(0):
            second = self.client.get("/api/v1/courses/")
        self.assertEqual(second.content, first.content)

        self.login_as(self.student)
        with self.assertNumQueries(1):  # only the JWT user lookup; the body comes from cache
            authed = self.client.get("/api/v1/courses/")
        self.assertEqual(authed.status_code, 200)
        self.assertEqual(authed.content, first.content)

class TestCourseDetailAPI(CourseAPITestMixin, TestCase):
    def test_get_course_detail(self):
        response = self.client.get("/api/v1/courses/test-course/")
        self.assertEqual(response.status_code, 200)
        data = response.data["data"]
        self.assertEqual(data["name"], "Test Course")
        self.assertIn("modules", data)
        self.assertIn("skills", data)

    def test_nonexistent_course_returns_404(self):
        response = self.client.get("/api/v1/courses/nonexistent/")
        self.assertEqual(response.status_code, 404)


class TestCourseCreateAPI(CourseAPITestMixin, TestCase):
    def test_instructor_can_create_course(self):
        self.login_as(self.instructor)
        response = self.client.post("/api/v1/courses/", {
            "name": "New Course",
            "description": "New course description",
            "duration": "5 days",
            "price": "500.00",
        }, format="json")
        self.assertEqual(response.status_code, 201)

    def test_student_cannot_create_course(self):
        self.login_as(self.student)
        response = self.client.post("/api/v1/courses/", {
            "name": "Student Course",
            "description": "Should fail",
            "duration": "5 days",
            "price": "500.00",
        }, format="json")
        self.assertEqual(response.status_code, 403)


class TestEnrollmentAPI(CourseAPITestMixin, TestCase):
    def test_student_can_enroll(self):
        self.login_as(self.student)
        response = self.client.post("/api/v1/courses/test-course/enroll/")
        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            Enrollment.objects.filter(student=self.student, course=self.course).exists()
        )

    def test_duplicate_enrollment_fails(self):
        self.login_as(self.student)
        self.client.post("/api/v1/courses/test-course/enroll/")
        response = self.client.post("/api/v1/courses/test-course/enroll/")
        self.assertEqual(response.status_code, 409)

    def test_list_my_enrollments(self):
        self.login_as(self.student)
        self.client.post("/api/v1/courses/test-course/enroll/")
        response = self.client.get("/api/v1/enrollments/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["data"]["results"]), 1)

    def test_drop_enrollment(self):
        self.login_as(self.student)
        self.client.post("/api/v1/courses/test-course/enroll/")
        enrollment = Enrollment.objects.get(student=self.student, course=self.course)
        response = self.client.post(f"/api/v1/enrollments/{enrollment.id}/drop/")
        self.assertEqual(response.status_code, 200)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, "dropped")

    def test_unauthenticated_cannot_enroll(self):
        response = self.client.post("/api/v1/courses/test-course/enroll/")
        self.assertIn(response.status_code, [401, 403])


class TestCertificateAPI(CourseAPITestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.cert = Certificate.objects.create(
            certificate_id="ALG26FCPF04296",
            intern_id="ALG26DIGAM0303",
            student_name="Vignesh.R",
            certificate_type="Certification Of Internship",
            title="SQL AI SPARK Team Fellow",
            description="Has successfully completed a Digital Marketing Certification program...",
            worked_tools_text="Google Ads, Google Analytics, SEO tools",
            badge_text="SPARK",
            is_verified=True
        )

    def test_retrieve_certificate_publicly(self):
        response = self.client.get("/api/v1/certificates/ALG26FCPF04296/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["student_name"], "Vignesh.R")
        self.assertEqual(response.data["intern_id"], "ALG26DIGAM0303")
        self.assertEqual(response.data["title"], "SQL AI SPARK Team Fellow")

    def test_retrieve_nonexistent_certificate_404(self):
        response = self.client.get("/api/v1/certificates/NONEXISTENT/")
        self.assertEqual(response.status_code, 404)

