from rest_framework import serializers
from contactform.models import ContactForm

class SigninProfileSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="full_name")
    location = serializers.CharField(required=False, allow_blank=True, default="")
    specific_interests = serializers.CharField(source="message", required=False, allow_blank=True, default="")
    agreed_to_terms = serializers.BooleanField(required=False, default=True)

    class Meta:
        model = ContactForm
        fields = [
            "name", "email", "phone", "college", "branch", "location",
            "course_interested", "employment_status", "years_of_experience",
            "passed_out_year", "specific_interests", "agreed_to_terms"
        ]

    def create(self, validated_data):
        validated_data.pop("agreed_to_terms", None)
        validated_data["form_type"] = "lead"
        return super().create(validated_data)


class Step1Serializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20)


class RequestOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()


class VerifyOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp_code = serializers.CharField(max_length=6)


class Step2Serializer(serializers.Serializer):
    email = serializers.EmailField()
    verification_token = serializers.CharField(required=False, allow_blank=True, default="")

    # Personal & academic (TRD §3 Step 1 — kept on this call since duplicate
    # detection in Step 1 already needs to happen before any of this is known)
    dob = serializers.CharField(max_length=20)
    parent_phone = serializers.CharField(max_length=20)
    city = serializers.CharField(max_length=100, help_text="Single free-text location field (TRD: one field only).")
    college = serializers.CharField(max_length=255)
    branch = serializers.CharField(max_length=100)
    degree_level = serializers.ChoiceField(
        choices=["diploma", "bachelors", "masters", "phd", "other"], required=False, allow_blank=True, default=""
    )
    graduation_year = serializers.IntegerField(min_value=1990, max_value=2040, required=False, allow_null=True, default=None)
    current_year = serializers.CharField(max_length=20)

    # Registration type / batch / program
    batch_type_code = serializers.CharField(max_length=20)
    program_slug = serializers.CharField(required=False, allow_blank=True, default="")

    # Motivation + terms
    why_join = serializers.CharField()
    terms_agreed = serializers.BooleanField()


class Step3Serializer(serializers.Serializer):
    registration_id = serializers.IntegerField()
    email = serializers.EmailField()
    total_amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    registration_fee_paying = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    consent_policy_version = serializers.CharField(max_length=20)
    # Only required for a first-time identity that has no usable password yet —
    # register_step3 enforces that, since whether it's actually needed depends on
    # a DB lookup (has_usable_password) the serializer itself can't see.
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    def validate(self, data):
        password = data.get("password")
        confirm_password = data.get("confirm_password")
        if password and password != confirm_password:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return data
