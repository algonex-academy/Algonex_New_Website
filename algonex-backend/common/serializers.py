from django.db import models
from rest_framework import serializers
from .models import Media


class SmartImageField(serializers.ImageField):
    """Returns absolute URLs as-is instead of prepending MEDIA_URL."""

    def to_representation(self, value):
        if not value:
            return None
        # If the stored value is already an absolute URL, return it directly
        name = value.name if hasattr(value, "name") else str(value)
        if name.startswith(("http://", "https://")):
            return name
        return super().to_representation(value)


class SmartImageModelSerializer(serializers.ModelSerializer):
    """ModelSerializer whose image fields pass externally hosted URLs through."""

    serializer_field_mapping = {
        **serializers.ModelSerializer.serializer_field_mapping,
        models.ImageField: SmartImageField,
    }


class MediaSerializer(serializers.ModelSerializer):
    image = SmartImageField()

    class Meta:
        model = Media
        fields = ["id", "image", "caption", "order"]
