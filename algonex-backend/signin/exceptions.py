from rest_framework.exceptions import APIException
from rest_framework import status


class UserNotFound(APIException):
    status_code = status.HTTP_404_NOT_FOUND
    default_detail = "No account found with this email."
    default_code = "USER_NOT_FOUND"


class TermsNotAgreed(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "You must agree to the terms and conditions."
    default_code = "TERMS_NOT_AGREED"


class InvalidOTP(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "Invalid or expired verification code."
    default_code = "INVALID_OTP"


class VerificationRequired(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_detail = "An account already exists for this email. Verify ownership to continue."
    default_code = "VERIFICATION_REQUIRED"


class ProgramRequired(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "A program/batch selection is required for this registration type."
    default_code = "PROGRAM_REQUIRED"


class InvalidFeeAmounts(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "Invalid fee amounts."
    default_code = "INVALID_FEE_AMOUNTS"


class RegistrationNotFound(APIException):
    status_code = status.HTTP_404_NOT_FOUND
    default_detail = "No draft registration found for this ID."
    default_code = "REGISTRATION_NOT_FOUND"


class PasswordRequired(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "Please set a password to finish creating your account."
    default_code = "PASSWORD_REQUIRED"
