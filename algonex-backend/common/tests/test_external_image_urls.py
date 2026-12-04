import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from courses.models import Course
from showcase.models import StudentProject

EXTERNAL = "https://images.unsplash.com/photo-1?w=600&auto=format&fit=crop"


@pytest.fixture
def course(db):
    instructor = get_user_model().objects.create_user(
        email="i@test.com", password="pass123", first_name="I", last_name="N", role="instructor",
    )
    return Course.objects.create(
        instructor=instructor, name="Ext", description="d", duration="1 day",
        price="1.00", is_published=True, slug="ext", image=EXTERNAL, banner=EXTERNAL,
    )


def test_course_list_and_detail_return_external_image_url_unchanged(course):
    client = APIClient()

    listed = client.get("/api/v1/courses/").data["data"]["results"][0]
    detail = client.get("/api/v1/courses/ext/").data["data"]

    assert listed["image"] == EXTERNAL
    assert detail["image"] == EXTERNAL
    assert detail["banner"] == EXTERNAL


def test_featured_project_returns_external_thumbnail_unchanged(course):
    StudentProject.objects.create(
        title="P", slug="p", description="d", thumbnail=EXTERNAL, student_name="S",
        course=course, batch_year=2026, is_featured=True, is_published=True,
    )

    data = APIClient().get("/api/v1/projects/featured/").data["data"]

    assert data[0]["thumbnail"] == EXTERNAL


def test_chatbot_tools_return_external_image_url_unchanged(course):
    from buddy.tools import _image_url

    assert _image_url(course.image) == EXTERNAL
    assert _image_url(Course(image="courses/images/a.png").image).endswith("/media/courses/images/a.png")
    assert _image_url(Course().image) is None
