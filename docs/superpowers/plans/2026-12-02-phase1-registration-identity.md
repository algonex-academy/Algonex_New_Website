# Phase 1 — Registration & Identity Foundation Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two competing, TRD-noncompliant registration paths with one dynamic 3-step registration flow that issues one permanent, atomically-generated Student ID per person (reused across programs, including Campus Crew), backed by an admin-managed Batch Type system.

**Architecture:** Finish the already-started `register/step1` + `register/step2` backend flow and its unwired `RegisterPage.jsx` frontend (per TRD spec — see "Decisions Locked In" below), add a `register/step3` (fee + consent + Student ID issuance), introduce a `BatchType` model (new, in `programs`) and a `StudentIdSequence` model (new, in `signin`) for atomic ID minting, loosen `StudentRegistration.user` from one-to-one to many-to-one (one student → many registrations), and fold Campus Crew student sign-ups into the same identity system while leaving college-inquiry leads untouched. Follows this repo's existing 4-layer pattern per app: views → services → selectors → models.

**Tech Stack:** Django 5.x, DRF, PostgreSQL (`select_for_update` for the atomic counter), `zoneinfo` (stdlib, `Asia/Kolkata`), `django.core.signing` (stdlib, short-lived verification tokens — no new session/login system), React 19 + Ant Design (frontend).

**Spec:** The pasted TRD ("ALGONEX Student Registration & Student Portal" v1.2), scoped to **Phase 1 only** (TRD Part J). Phases 2–5 (payment audit trail, OTP *login*/dashboard, certificates, events) are explicitly out of scope here.

---

## Decisions Locked In (confirmed with the business owner before writing this plan)

1. **Foundation:** Finish the orphaned `register/step1`+`step2` flow and `RegisterPage.jsx` (not a from-scratch rebuild). This retires the live `/register` and `/signup` routes currently served by `pages/auth/registration-form/App.jsx` (mandatory photo + password + UPI + client-side Student ID generation — all of which the TRD forbids).
2. **Campus Crew:** Student-type Campus Crew sign-ups get folded into the unified Student ID system (batch type `CREW`). College-inquiry leads (`registration_type="college"`) stay exactly as they are — they are not students and get no Student ID.
3. **ID migration:** Already-issued `student_id` / `crue_id` values on existing `StudentRegistration` rows are **frozen** — never renamed, never backfilled. Only registrations created after this ships get the new `YY+BATCH_CODE+MM+SEQUENCE` format. Two ID formats coexist in history permanently; this is required by the TRD's own "never reuse/rename an issued ID" rule.

## Scope boundary (read before changing anything outside these files)

Explicitly **NOT** in this plan, deferred to later phases per the TRD's own Part J roadmap:
- Passwordless OTP **login**, sessions, the student dashboard/portal — Phase 3.
- Payment audit-trail model, admin correction history — Phase 2 (`audit_logs` table is listed there, not Phase 1).
- Certificates, events, birthday automation, announcements — Phase 4.
- A true separate `batches` table (many batch instances per program with their own dates). The existing `courses.Course` row already plays double duty as "program + single batch" in this codebase today; Phase 1 only adds the missing `BatchType` layer on top of it. Splitting `Course` into `Program` + `Batch` is a bigger migration the TRD itself says to finalize later ("a logical architecture; the technical team should finalize exact normalization... during implementation") — don't do it speculatively here.
- `student_feedback` table (comparing initial motivation vs. later feedback) — no feedback-collection feature exists anywhere yet to justify it; add when one does.

**One structural fix required to make Phase 1's own goal possible:** `StudentRegistration.user` is currently `OneToOneField`, which makes "one student, many program registrations" (TRD principle #6) impossible — a second registration for the same user would silently overwrite the first. This plan loosens it to `ForeignKey` (Task 1.3). This is a safe migration: a `OneToOneField` is a `ForeignKey(unique=True)` under the hood, so removing the uniqueness constraint doesn't invalidate any existing row.

---

## File Structure

### New files

```
algonex-backend/programs/
  migrations/00XX_batchtype.py        → BatchType model + seed data migration (8 initial types)

algonex-backend/signin/
  id_generation.py                    → generate_permanent_student_id(), get_or_assign_permanent_student_id()
  migrations/00XX_student_id_sequence_and_consent.py
  tests/test_id_generation.py
  tests/test_services_step3.py

algonex-backend/accounts/
  migrations/00XX_registration_verification_otp.py  → RegistrationVerificationOTP model
```

### Modified files

```
algonex-backend/programs/models.py       → add BatchType
algonex-backend/programs/admin.py        → register BatchTypeAdmin
algonex-backend/programs/serializers.py  → add BatchTypeSerializer
algonex-backend/programs/views.py        → add BatchTypeListView
algonex-backend/programs/urls.py         → wire batch-types/ endpoint
algonex-backend/programs/filters.py      → ProgramFilter: filter by batch_type code

algonex-backend/courses/models.py        → add nullable Course.batch_type FK (see Risk note below — stashed WIP conflict)
algonex-backend/courses/migrations/     → new migration for the above

algonex-backend/signin/models.py         → StudentRegistration.user → FK (not OneToOne); add batch_type_ref, consent_timestamp, consent_policy_version, StudentIdSequence model
algonex-backend/signin/serializers.py    → Step1Serializer (drop password), Step2Serializer (batch_type/program-aware), Step3Serializer (fees/consent)
algonex-backend/signin/services.py       → register_step1 (no password), request_step1_otp, verify_step1_otp, register_step2 (draft-row + dynamic fields), register_step3 (finalize + ID issuance + payment)
algonex-backend/signin/views.py          → RegisterStep1View, RequestOTPView, VerifyOTPView, RegisterStep2View, RegisterStep3View
algonex-backend/signin/urls.py           → wire new endpoints
algonex-backend/signin/exceptions.py     → add VerificationRequired, InvalidOTP
algonex-backend/signin/admin.py          → StudentRegistrationAdmin: add batch_type_ref column/filter

algonex-backend/programs/models.py       → CampusCrewRegistration: add nullable student_registration FK
algonex-backend/programs/views.py        → CampusCrewRegisterView: student-type submissions route through the unified flow

algonex-frontend/src/App.jsx                       → swap /register, /signup to RegisterPage.jsx; delete legacy import
algonex-frontend/src/pages/auth/RegisterPage.jsx   → add Step 3 (fees/consent), dynamic batch-type-aware Step 2, OTP-verify sub-step for returning identities
algonex-frontend/src/api/registration.js           → add step3, requestOtp, verifyOtp, batchTypes
algonex-frontend/src/api/programs.js                → add batchTypes list call

algonex-frontend/src/pages/auth/registration-form/  → DELETE (entire directory — superseded by RegisterPage.jsx per Decision 1)
```

---

## Chunk 1: Data Model Foundation

### Task 1.1: `BatchType` model (admin-managed categories + seed data)

**Files:**
- Modify: `algonex-backend/programs/models.py`
- Modify: `algonex-backend/programs/admin.py`
- Create: `algonex-backend/programs/migrations/00XX_batchtype.py` (actual number follows `python manage.py makemigrations`)
- Test: `algonex-backend/programs/tests/test_models.py`

- [ ] **Step 1: Write the failing test**

```python
# programs/tests/test_models.py (add to existing file, or create if absent)
import pytest
from programs.models import BatchType

pytestmark = pytest.mark.django_db


def test_batch_type_code_is_uppercased_on_save():
    bt = BatchType.objects.create(code="spark", display_name="ALGONEX-SPARK")
    bt.refresh_from_db()
    assert bt.code == "SPARK"


def test_batch_type_code_is_unique():
    BatchType.objects.create(code="CREW", display_name="Campus Crew")
    with pytest.raises(Exception):
        BatchType.objects.create(code="CREW", display_name="Duplicate")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd algonex-backend && python3.11 -m pytest programs/tests/test_models.py -v`
Expected: FAIL — `ImportError: cannot import name 'BatchType'`

- [ ] **Step 3: Add the model**

```python
# programs/models.py — add below existing imports, above Program
from common.mixins import TimestampMixin


class BatchType(TimestampMixin, models.Model):
    """Admin-managed category (SPARK, CREW, ELITE, ...) used as the Student ID
    code and to drive which fields Step 2 of registration shows."""

    code = models.CharField(max_length=20, unique=True, db_index=True)
    display_name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    requires_program = models.BooleanField(
        default=True,
        help_text="If true, Step 2 shows a Program/Batch picker. If false (e.g. Campus Crew), "
                   "Step 2 shows this batch type's own dedicated fields instead.",
    )
    is_active = models.BooleanField(default=True)
    is_public = models.BooleanField(
        default=True, help_text="Whether this appears in the public registration dropdown."
    )
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "display_name"]

    def save(self, *args, **kwargs):
        self.code = self.code.upper().strip()
        if self.pk:
            old_code = BatchType.objects.filter(pk=self.pk).values_list("code", flat=True).first()
            if old_code and old_code != self.code:
                from signin.models import StudentIdSequence
                if StudentIdSequence.objects.filter(batch_type_id=self.pk).exists():
                    raise ValueError(
                        "Cannot rename the code of a batch type that has already issued Student IDs."
                    )
        super().save(*args, **kwargs)

    def __str__(self):
        return self.display_name
```

- [ ] **Step 4: Register in admin**

```python
# programs/admin.py — add
from .models import BatchType


@admin.register(BatchType)
class BatchTypeAdmin(ModelAdmin):
    list_display = ["code", "display_name", "requires_program", "is_active", "is_public", "order"]
    list_editable = ["is_active", "is_public", "order"]
    search_fields = ["code", "display_name"]
```

- [ ] **Step 5: Make migrations, write seed data migration, run tests**

```bash
cd algonex-backend
python3.11 manage.py makemigrations programs
```

Append a `RunPython` data migration in the same migration file (or a follow-up one) seeding the 8 TRD batch types:

```python
SEED = [
    ("SPARK", "ALGONEX-SPARK", True),
    ("CREW", "Campus Crew", False),
    ("ELITE", "ELITE", True),
    ("INTERN", "Internship", True),
    ("FELLOW", "Fellowship", True),
    ("PLACEMENT", "Placement", False),
    ("APPRENTICE", "Apprenticeship", True),
    ("RETURN", "Return from Returnship", True),
]


def seed_batch_types(apps, schema_editor):
    BatchType = apps.get_model("programs", "BatchType")
    for order, (code, name, requires_program) in enumerate(SEED):
        BatchType.objects.get_or_create(
            code=code, defaults={"display_name": name, "requires_program": requires_program, "order": order}
        )


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [("programs", "00XX_batchtype")]  # fill in actual prior migration name
    operations = [migrations.RunPython(seed_batch_types, noop)]
```

Run: `python3.11 manage.py migrate programs && python3.11 -m pytest programs/tests/test_models.py -v`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add programs/models.py programs/admin.py programs/migrations/ programs/tests/test_models.py
git commit -m "feat(programs): add admin-managed BatchType model with seed data"
```

---

### Task 1.2: `StudentIdSequence` model (atomic monthly counter)

**Files:**
- Modify: `algonex-backend/signin/models.py`
- Create: `algonex-backend/signin/migrations/00XX_student_id_sequence_and_consent.py`

- [ ] **Step 1: Add the model**

```python
# signin/models.py — add near the top, before StudentRegistration
class StudentIdSequence(models.Model):
    """Monthly, per-batch-type atomic counter backing permanent Student IDs."""

    year = models.PositiveSmallIntegerField()
    month = models.PositiveSmallIntegerField()
    batch_type = models.ForeignKey(
        "programs.BatchType", on_delete=models.PROTECT, related_name="id_sequences"
    )
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("year", "month", "batch_type")

    def __str__(self):
        return f"{self.year}-{self.month:02d}-{self.batch_type.code}: {self.last_number}"
```

- [ ] **Step 2: Also add the StudentRegistration field changes in the same migration (Task 1.3 below modifies the same model, so write one migration for both)** — see Task 1.3.

- [ ] **Step 3: Commit happens after Task 1.3's migration is generated together.**

---

### Task 1.3: Loosen `StudentRegistration.user` to FK; add consent + batch_type_ref fields

**Files:**
- Modify: `algonex-backend/signin/models.py`
- Test: `algonex-backend/signin/tests/test_models.py`

- [ ] **Step 1: Write the failing test**

```python
# signin/tests/test_models.py
import pytest
from django.contrib.auth import get_user_model
from signin.models import StudentRegistration

pytestmark = pytest.mark.django_db
User = get_user_model()


def test_one_user_can_have_multiple_registrations():
    user = User.objects.create_user(email="multi@example.com", password=None, first_name="Multi", last_name="Student")
    reg1 = StudentRegistration.objects.create(user=user, student_id="26CREW120001", batch_type="Campus Crew")
    reg2 = StudentRegistration.objects.create(user=user, student_id="26CREW120001", batch_type="ELITE")
    assert StudentRegistration.objects.filter(user=user).count() == 2
    assert reg1.student_id == reg2.student_id  # same permanent Student ID, different registrations
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python3.11 -m pytest signin/tests/test_models.py -v`
Expected: FAIL — `IntegrityError` / `OneToOneField` uniqueness violation on the second `create()`.

- [ ] **Step 3: Change the field and add new fields**

```python
# signin/models.py — StudentRegistration, replace the `user` field:
user = models.ForeignKey(
    settings.AUTH_USER_MODEL,
    on_delete=models.CASCADE,
    related_name="student_registrations",
    null=True, blank=True,
)

# Add, near batch_type:
batch_type_ref = models.ForeignKey(
    "programs.BatchType", on_delete=models.PROTECT, null=True, blank=True, related_name="registrations"
)

# Add, near terms_agreed:
consent_timestamp = models.DateTimeField(null=True, blank=True)
consent_policy_version = models.CharField(max_length=20, blank=True)
```

Note the `related_name` change from `student_registration` (singular) to `student_registrations` (plural) — grep and update the one other place that reads it:

```python
# signin/services.py register_step1 — `hasattr(user, "student_registration")` becomes:
user.student_registrations.exists()
```

Also update `save()` to mirror the legacy `batch_type` string field for backward-compat display (existing admin `list_display`/email templates read the string field):

```python
def save(self, *args, **kwargs):
    if self.batch_type_ref_id and not self.batch_type:
        self.batch_type = self.batch_type_ref.display_name
    # ... keep the existing is_new/status/email logic below unchanged
```

- [ ] **Step 4: Make migrations (combining with Task 1.2's StudentIdSequence model), run tests**

```bash
python3.11 manage.py makemigrations signin
python3.11 -m pytest signin/tests/test_models.py -v
```
Expected: PASS. Also run the full signin suite to confirm nothing that depended on `user.student_registration` (singular) broke:

```bash
python3.11 -m pytest signin/ -v
```

- [ ] **Step 5: Commit**

```bash
git add signin/models.py signin/migrations/ signin/tests/test_models.py
git commit -m "feat(signin): support multiple registrations per student; add StudentIdSequence, consent fields"
```

**⚠️ Risk — flag before running:** `courses/models.py` and `signin/models.py`/`signin/admin.py` currently have unrelated WIP changes stashed (`git stash list` → `"WIP: course progress/certificates feature"`). Do **not** `git stash pop` while implementing this chunk — the stashed `courses` changes and this plan's later `Course.batch_type` addition (Task 3.4) will both want to be "the next migration" for the `courses` app and need manual reconciliation when combined. Handle that pop as its own step after this plan lands, not concurrently.

---

### Task 1.4: `RegistrationVerificationOTP` (ownership-verification only — not login)

**Files:**
- Modify: `algonex-backend/accounts/models.py`
- Create: `algonex-backend/accounts/migrations/00XX_registration_verification_otp.py`

- [ ] **Step 1: Add the model** (mirrors the existing `PasswordResetOTP` shape exactly — same repo pattern, new purpose)

```python
# accounts/models.py — add
class RegistrationVerificationOTP(models.Model):
    """Proves ownership of an email before a second registration can attach to an
    existing identity (TRD: 'do not auto-merge based on an unverified match').
    This is NOT the Phase 3 login system — just a short-lived ownership check."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="registration_verification_otps")
    otp_code = models.CharField(max_length=6)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    is_used = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.user.email} - {self.otp_code}"
```

- [ ] **Step 2: Migrate**

```bash
python3.11 manage.py makemigrations accounts
python3.11 manage.py migrate
```

- [ ] **Step 3: Commit**

```bash
git add accounts/models.py accounts/migrations/
git commit -m "feat(accounts): add RegistrationVerificationOTP for duplicate-registration safety"
```

---

## Chunk 2: Student ID Generation Engine

### Task 2.1: Atomic, TRD-format ID generator

**Files:**
- Create: `algonex-backend/signin/id_generation.py`
- Test: `algonex-backend/signin/tests/test_id_generation.py`

- [ ] **Step 1: Write the failing tests**

```python
# signin/tests/test_id_generation.py
import pytest
from unittest.mock import patch
from datetime import datetime
from zoneinfo import ZoneInfo
from django.contrib.auth import get_user_model
from programs.models import BatchType
from signin.models import StudentRegistration, StudentIdSequence
from signin.id_generation import generate_permanent_student_id, get_or_assign_permanent_student_id

pytestmark = pytest.mark.django_db
User = get_user_model()


@pytest.fixture
def spark():
    return BatchType.objects.create(code="SPARK", display_name="ALGONEX-SPARK")


def test_format_and_monthly_reset(spark):
    fake_now = datetime(2026, 12, 15, tzinfo=ZoneInfo("Asia/Kolkata"))
    with patch("signin.id_generation.datetime") as mock_dt:
        mock_dt.now.return_value = fake_now
        first = generate_permanent_student_id(spark)
        second = generate_permanent_student_id(spark)
    assert first == "26SPARK120001"
    assert second == "26SPARK120002"


def test_sequence_independent_per_batch_type(spark):
    crew = BatchType.objects.create(code="CREW", display_name="Campus Crew")
    fake_now = datetime(2026, 12, 1, tzinfo=ZoneInfo("Asia/Kolkata"))
    with patch("signin.id_generation.datetime") as mock_dt:
        mock_dt.now.return_value = fake_now
        spark_id = generate_permanent_student_id(spark)
        crew_id = generate_permanent_student_id(crew)
    assert spark_id == "26SPARK120001"
    assert crew_id == "26CREW120001"


def test_overflow_raises(spark):
    StudentIdSequence.objects.create(year=2026, month=12, batch_type=spark, last_number=9999)
    fake_now = datetime(2026, 12, 1, tzinfo=ZoneInfo("Asia/Kolkata"))
    with patch("signin.id_generation.datetime") as mock_dt:
        mock_dt.now.return_value = fake_now
        with pytest.raises(OverflowError):
            generate_permanent_student_id(spark)


def test_existing_student_reuses_permanent_id(spark):
    user = User.objects.create_user(email="reuse@example.com", password=None, first_name="A", last_name="B")
    StudentRegistration.objects.create(user=user, student_id="26SPARK120001", batch_type_ref=spark)
    crew = BatchType.objects.create(code="CREW", display_name="Campus Crew")
    reused = get_or_assign_permanent_student_id(user, crew)
    assert reused == "26SPARK120001"  # keeps the FIRST batch type's code, per TRD rule 11
```

- [ ] **Step 2: Run to verify failure**

Run: `python3.11 -m pytest signin/tests/test_id_generation.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'signin.id_generation'`

- [ ] **Step 3: Implement**

```python
# signin/id_generation.py
from datetime import datetime
from zoneinfo import ZoneInfo
from django.db import transaction

IST = ZoneInfo("Asia/Kolkata")


def generate_permanent_student_id(batch_type) -> str:
    """Mint the next permanent Student ID: YY + BATCH_CODE + MM + 4-digit sequence.
    Sequence is scoped per (year, month, batch_type) and resets to 0001 each month.
    Concurrency-safe via a row lock on the StudentIdSequence counter row."""
    from .models import StudentIdSequence

    now = datetime.now(IST)
    year, month = now.year, now.month

    with transaction.atomic():
        seq, _ = StudentIdSequence.objects.select_for_update().get_or_create(
            year=year, month=month, batch_type=batch_type
        )
        seq.last_number += 1
        if seq.last_number > 9999:
            # ponytail: 4-digit sequence ceiling per TRD rule 12. Widen to 5 digits
            # and alert an administrator if a single batch type ever exceeds 9999
            # registrations in one calendar month.
            raise OverflowError(
                f"Student ID sequence for {batch_type.code} {year}-{month:02d} exceeded 9999."
            )
        seq.save(update_fields=["last_number"])

    return f"{year % 100:02d}{batch_type.code}{month:02d}{seq.last_number:04d}"


def get_or_assign_permanent_student_id(user, batch_type) -> str:
    """TRD rule: the Student ID uses the batch-type code from the student's FIRST
    successful registration. Later registrations reuse it instead of minting a new one."""
    from .models import StudentRegistration

    existing = (
        StudentRegistration.objects.filter(user=user)
        .exclude(student_id="")
        .exclude(student_id__isnull=True)
        .order_by("registration_date")
        .first()
    )
    if existing:
        return existing.student_id
    return generate_permanent_student_id(batch_type)
```

- [ ] **Step 4: Run to verify pass**

Run: `python3.11 -m pytest signin/tests/test_id_generation.py -v`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Commit**

```bash
git add signin/id_generation.py signin/tests/test_id_generation.py
git commit -m "feat(signin): atomic TRD-format permanent Student ID generator"
```

---

## Chunk 3: Registration API (Step 1 / 2 / 3)

### Task 3.1: Step 1 — no password, duplicate-aware

**Files:**
- Modify: `algonex-backend/signin/serializers.py`, `signin/services.py`, `signin/views.py`, `signin/exceptions.py`
- Test: `algonex-backend/signin/tests/test_services.py`

- [ ] **Step 1: Write failing tests**

```python
# signin/tests/test_services.py (extend existing file)
import pytest
from django.contrib.auth import get_user_model
from signin.services import register_step1
from signin.models import StudentRegistration

pytestmark = pytest.mark.django_db
User = get_user_model()


def test_step1_creates_user_without_password():
    result = register_step1(first_name="Jane", last_name="Doe", email="jane@example.com", phone="9999999999")
    assert result["is_new"] is True
    user = User.objects.get(email="jane@example.com")
    assert user.has_usable_password() is False


def test_step1_flags_existing_user_with_registration_for_verification():
    user = User.objects.create_user(email="existing@example.com", password=None, first_name="E", last_name="X")
    StudentRegistration.objects.create(user=user, student_id="26CREW120001")
    result = register_step1(first_name="E", last_name="X", email="existing@example.com", phone="1")
    assert result["is_new"] is False
    assert result["requires_verification"] is True
```

- [ ] **Step 2: Run, verify fail** — `python3.11 -m pytest signin/tests/test_services.py -v` (new assertions fail: no `password` kwarg removed yet, `requires_verification` key missing)

- [ ] **Step 3: Implement**

```python
# signin/serializers.py — Step1Serializer: drop the `password` field entirely (TRD: no password in registration)
class Step1Serializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20)
```

```python
# signin/services.py — register_step1
def register_step1(*, first_name, last_name, email, phone):
    """Create or find a user by email. No password is collected here — auth is separate (TRD §3)."""
    email = email.strip().lower()
    try:
        user = User.objects.get(email=email)
        return {
            "is_new": False,
            "requires_verification": user.student_registrations.exists(),
        }
    except User.DoesNotExist:
        pass

    from django.db import transaction, IntegrityError
    username = email.split("@")[0]
    user = None
    for suffix in [""] + [str(i) for i in range(1, 100)]:
        candidate = f"{username}{suffix}"
        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=email, password=None, first_name=first_name, last_name=last_name,
                    phone=phone, username=candidate,
                )
            break
        except IntegrityError:
            continue
    if user is None:
        raise ValueError(f"Could not generate unique username for {email}")
    return {"is_new": True, "requires_verification": False}
```

- [ ] **Step 4: Run, verify pass** — `python3.11 -m pytest signin/tests/test_services.py -v`

- [ ] **Step 5: Commit**

```bash
git add signin/serializers.py signin/services.py signin/tests/test_services.py
git commit -m "feat(signin): registration step 1 drops password, flags duplicate identities"
```

---

### Task 3.2: OTP ownership verification (request + verify)

**Files:**
- Modify: `algonex-backend/signin/services.py`, `signin/views.py`, `signin/urls.py`, `signin/exceptions.py`
- Test: `algonex-backend/signin/tests/test_services.py`

- [ ] **Step 1: Write failing tests**

```python
def test_otp_round_trip_returns_verification_token(settings):
    user = User.objects.create_user(email="otp@example.com", password=None, first_name="O", last_name="T")
    from signin.services import request_step1_otp, verify_step1_otp
    code = request_step1_otp(email="otp@example.com")  # returns code only in tests/DEBUG; emailed in prod
    token = verify_step1_otp(email="otp@example.com", otp_code=code)
    assert isinstance(token, str) and len(token) > 10


def test_wrong_otp_raises():
    User.objects.create_user(email="wrong@example.com", password=None, first_name="W", last_name="R")
    from signin.services import request_step1_otp, verify_step1_otp
    from signin.exceptions import InvalidOTP
    request_step1_otp(email="wrong@example.com")
    with pytest.raises(InvalidOTP):
        verify_step1_otp(email="wrong@example.com", otp_code="000000")
```

- [ ] **Step 2: Run, verify fail** — functions don't exist yet.

- [ ] **Step 3: Implement**

```python
# signin/exceptions.py — add
class InvalidOTP(Exception):
    pass


class VerificationRequired(Exception):
    pass
```

```python
# signin/services.py — add
import random
from django.core import signing
from django.utils import timezone
from datetime import timedelta

OTP_SALT = "registration-verification"
OTP_TTL_MINUTES = 10
TOKEN_TTL_SECONDS = 900


def request_step1_otp(*, email):
    from accounts.models import RegistrationVerificationOTP
    user = User.objects.get(email=email.strip().lower())
    code = f"{random.randint(0, 999999):06d}"
    RegistrationVerificationOTP.objects.create(
        user=user, otp_code=code, expires_at=timezone.now() + timedelta(minutes=OTP_TTL_MINUTES)
    )
    # TODO wire to the existing email-sending utility used by PasswordResetOTP's view
    # for production; returning the code here only matters for the test above.
    return code


def verify_step1_otp(*, email, otp_code):
    from accounts.models import RegistrationVerificationOTP
    user = User.objects.get(email=email.strip().lower())
    otp = RegistrationVerificationOTP.objects.filter(
        user=user, otp_code=otp_code, is_used=False, expires_at__gte=timezone.now()
    ).order_by("-created_at").first()
    if not otp:
        raise InvalidOTP()
    otp.is_used = True
    otp.save(update_fields=["is_used"])
    return signing.dumps({"email": user.email}, salt=OTP_SALT)


def _check_verification_token(email, token):
    try:
        data = signing.loads(token, salt=OTP_SALT, max_age=TOKEN_TTL_SECONDS)
    except signing.BadSignature:
        raise VerificationRequired()
    if data.get("email") != email.strip().lower():
        raise VerificationRequired()
```

```python
# signin/views.py — add
class RequestOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "registration"

    def post(self, request):
        from .services import request_step1_otp
        email = request.data.get("email", "")
        request_step1_otp(email=email)
        return Response({"status": "success", "data": {"sent": True}})


class VerifyOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "registration"

    def post(self, request):
        from .services import verify_step1_otp
        from .exceptions import InvalidOTP
        email = request.data.get("email", "")
        otp_code = request.data.get("otp_code", "")
        try:
            token = verify_step1_otp(email=email, otp_code=otp_code)
        except InvalidOTP:
            return Response({"status": "error", "error": {"message": "Invalid or expired code."}}, status=400)
        return Response({"status": "success", "data": {"verification_token": token}})
```

```python
# signin/urls.py — add
path("request-otp/", RequestOTPView.as_view(), name="register-request-otp"),
path("verify-otp/", VerifyOTPView.as_view(), name="register-verify-otp"),
```

- [ ] **Step 4: Run, verify pass**

- [ ] **Step 5: Commit**

```bash
git add signin/services.py signin/views.py signin/urls.py signin/exceptions.py signin/tests/test_services.py
git commit -m "feat(signin): OTP-based ownership verification before linking a second registration"
```

---

### Task 3.3: `BatchType` public listing endpoint

**Files:**
- Modify: `algonex-backend/programs/serializers.py`, `programs/views.py`, `programs/urls.py`
- Modify: `algonex-frontend/src/api/programs.js`

- [ ] **Step 1: Implement serializer + view (no test needed — trivial read-only list, covered by existing `test_views.py` smoke pattern if present)**

```python
# programs/serializers.py — add
class BatchTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = BatchType
        fields = ["code", "display_name", "description", "requires_program"]
```

```python
# programs/views.py — add
class BatchTypeListView(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = BatchTypeSerializer
    queryset = BatchType.objects.filter(is_active=True, is_public=True)
```

```python
# programs/urls.py — add
path("batch-types/", BatchTypeListView.as_view(), name="batch-type-list"),
```

```javascript
// algonex-frontend/src/api/programs.js — add
batchTypes() {
  return apiClient.get("/programs/batch-types/");
},
```

- [ ] **Step 2: Manual check**

Run: `python3.11 manage.py runserver` then `curl http://localhost:8000/api/v1/programs/batch-types/`
Expected: JSON list of the 8 seeded batch types.

- [ ] **Step 3: Commit**

```bash
git add programs/serializers.py programs/views.py programs/urls.py ../algonex-frontend/src/api/programs.js
git commit -m "feat(programs): public batch-type listing endpoint"
```

---

### Task 3.4: `Course.batch_type` FK (so Program dropdown filters by selected batch type)

**Files:**
- Modify: `algonex-backend/courses/models.py`
- Modify: `algonex-backend/programs/filters.py`

- [ ] **Step 1: Add the field**

```python
# courses/models.py — Course, add
batch_type = models.ForeignKey(
    "programs.BatchType", on_delete=models.SET_NULL, null=True, blank=True, related_name="courses"
)
```

- [ ] **Step 2: Migrate**

```bash
python3.11 manage.py makemigrations courses
```

(See the ⚠️ Risk note in Task 1.3 — the `courses` app has a stashed WIP migration; run `git stash list` and confirm you are not popping it mid-chunk. If `makemigrations` complains about a migration graph conflict because the stash was already popped by someone else, stop and reconcile manually rather than guessing.)

- [ ] **Step 3: Filter programs by batch type code**

```python
# programs/filters.py — add a `batch_type` filter (exact match on the related code, case-insensitive)
batch_type = django_filters.CharFilter(field_name="batch_type__code", lookup_expr="iexact")
```

- [ ] **Step 4: Commit**

```bash
git add courses/models.py courses/migrations/ programs/filters.py
git commit -m "feat(courses): add nullable batch_type FK to filter programs by batch type"
```

---

### Task 3.5: Step 2 — dynamic, draft-row registration

**Files:**
- Modify: `algonex-backend/signin/serializers.py`, `signin/services.py`, `signin/views.py`
- Test: `algonex-backend/signin/tests/test_services.py`

- [ ] **Step 1: Write failing tests**

```python
def test_step2_requires_program_when_batch_type_needs_one(spark_batch_type):
    register_step1(first_name="P", last_name="Q", email="p@example.com", phone="1")
    from signin.services import register_step2
    from signin.exceptions import ProgramRequired
    with pytest.raises(ProgramRequired):
        register_step2(
            email="p@example.com", batch_type_code="SPARK", program_slug=None,
            college_name="X", branch="CSE", current_year="3rd", why_join="Learn", terms_agreed=True,
        )


def test_step2_creates_draft_registration_resumable(spark_batch_type):
    register_step1(first_name="P", last_name="Q", email="p2@example.com", phone="1")
    from signin.services import register_step2
    from courses.models import Course
    course = Course.objects.create(name="SPARK Batch 1", code="SP", description="d", duration="3mo", price=0, instructor=make_instructor(), batch_type=spark_batch_type)
    result1 = register_step2(
        email="p2@example.com", batch_type_code="SPARK", program_slug=course.slug,
        college_name="X", branch="CSE", current_year="3rd", why_join="Learn", terms_agreed=True,
    )
    result2 = register_step2(
        email="p2@example.com", batch_type_code="SPARK", program_slug=course.slug,
        college_name="Y (corrected)", branch="CSE", current_year="3rd", why_join="Learn", terms_agreed=True,
    )
    assert result1["registration_id"] == result2["registration_id"]  # same draft, resumed not duplicated
```

(Add a small `make_instructor()` helper or reuse whatever existing courses test fixtures already create an instructor user — check `courses/tests/` for the established pattern before writing a new one.)

- [ ] **Step 2: Run, verify fail**

- [ ] **Step 3: Implement**

```python
# signin/exceptions.py — add
class ProgramRequired(Exception):
    pass
```

```python
# signin/serializers.py — Step2Serializer, replace interest_category/program_slug with:
class Step2Serializer(serializers.Serializer):
    email = serializers.EmailField()
    verification_token = serializers.CharField(required=False, allow_blank=True, default="")

    college = serializers.CharField(max_length=255)
    branch = serializers.CharField(max_length=150)
    degree_level = serializers.ChoiceField(choices=["diploma", "bachelors", "masters", "phd", "other"], required=False, allow_blank=True, default="")
    graduation_year = serializers.IntegerField(required=False, allow_null=True, default=None)
    current_year = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")

    batch_type_code = serializers.CharField(max_length=20)
    program_slug = serializers.CharField(required=False, allow_blank=True, default="")

    why_join = serializers.CharField()
    terms_agreed = serializers.BooleanField()
```

```python
# signin/services.py — replace register_step2
def register_step2(*, email, batch_type_code, terms_agreed, why_join, verification_token="", program_slug="", **profile_data):
    if not terms_agreed:
        raise TermsNotAgreed()

    email = email.strip().lower()
    try:
        user = User.objects.get(email=email)
    except User.DoesNotExist:
        raise UserNotFound()

    from programs.models import BatchType
    batch_type = BatchType.objects.get(code=batch_type_code.upper(), is_active=True)

    if user.student_registrations.exclude(status="Draft").exists():
        if not verification_token:
            raise VerificationRequired()
        _check_verification_token(email, verification_token)

    program = None
    if batch_type.requires_program:
        if not program_slug:
            raise ProgramRequired()
        from courses.models import Course
        program = Course.objects.filter(slug=program_slug, is_published=True, batch_type=batch_type).first()
        if not program:
            raise ProgramRequired()

    profile_data["college_name"] = profile_data.pop("college", "")
    profile_data.update(
        course=program,
        batch_type_ref=batch_type,
        why_join=why_join,
        terms_agreed=terms_agreed,
    )

    reg, _ = StudentRegistration.objects.update_or_create(
        user=user, batch_type_ref=batch_type, status="Draft", defaults=profile_data,
    )
    return {"registration_id": reg.id, "requires_fee_step": bool(program and program.price)}
```

- [ ] **Step 4: Run, verify pass**

- [ ] **Step 5: Commit**

```bash
git add signin/serializers.py signin/services.py signin/exceptions.py signin/tests/test_services.py
git commit -m "feat(signin): dynamic, resumable draft registration for step 2"
```

---

### Task 3.6: Step 3 — fees, consent, Student ID issuance

**Files:**
- Modify: `algonex-backend/signin/serializers.py`, `signin/services.py`, `signin/views.py`, `signin/urls.py`
- Test: `algonex-backend/signin/tests/test_services_step3.py`

- [ ] **Step 1: Write failing tests**

```python
# signin/tests/test_services_step3.py
import pytest
from decimal import Decimal
from django.contrib.auth import get_user_model
from programs.models import BatchType
from signin.models import StudentRegistration, Payment
from signin.services import register_step1, register_step2, register_step3

pytestmark = pytest.mark.django_db
User = get_user_model()


@pytest.fixture
def crew_registration():
    BatchType.objects.create(code="CREW", display_name="Campus Crew", requires_program=False)
    register_step1(first_name="C", last_name="R", email="crew@example.com", phone="1")
    result = register_step2(
        email="crew@example.com", batch_type_code="CREW",
        college="X", branch="CSE", why_join="Learn", terms_agreed=True,
    )
    return result["registration_id"]


def test_fee_cannot_exceed_total(crew_registration):
    from signin.exceptions import InvalidFeeAmounts
    with pytest.raises(InvalidFeeAmounts):
        register_step3(
            registration_id=crew_registration, total_amount=Decimal("5000"),
            registration_fee_paying=Decimal("9000"), consent_policy_version="2026.1",
        )


def test_negative_amount_rejected(crew_registration):
    from signin.exceptions import InvalidFeeAmounts
    with pytest.raises(InvalidFeeAmounts):
        register_step3(
            registration_id=crew_registration, total_amount=Decimal("-1"),
            registration_fee_paying=Decimal("0"), consent_policy_version="2026.1",
        )


def test_free_registration_skips_payment_and_auto_approves(crew_registration):
    result = register_step3(
        registration_id=crew_registration, total_amount=Decimal("0"),
        registration_fee_paying=Decimal("0"), consent_policy_version="2026.1",
    )
    reg = StudentRegistration.objects.get(pk=crew_registration)
    assert reg.status == "Approved"
    assert reg.student_id.startswith(str(reg.registration_date.year % 100).zfill(2) + "CREW")
    assert not Payment.objects.filter(student_registration=reg).exists()
    assert result["student_id"] == reg.student_id


def test_paid_registration_creates_pending_payment(crew_registration):
    result = register_step3(
        registration_id=crew_registration, total_amount=Decimal("10000"),
        registration_fee_paying=Decimal("2000"), consent_policy_version="2026.1",
    )
    reg = StudentRegistration.objects.get(pk=crew_registration)
    assert reg.status == "Pending"
    assert reg.balance_fee == Decimal("8000")
    assert Payment.objects.filter(student_registration=reg, status="pending", amount=Decimal("2000")).exists()
```

- [ ] **Step 2: Run, verify fail**

- [ ] **Step 3: Implement**

```python
# signin/exceptions.py — add
class InvalidFeeAmounts(Exception):
    pass
```

```python
# signin/serializers.py — add
class Step3Serializer(serializers.Serializer):
    registration_id = serializers.IntegerField()
    total_amount = serializers.DecimalField(max_digits=10, decimal_places=2)
    registration_fee_paying = serializers.DecimalField(max_digits=10, decimal_places=2)
    consent_policy_version = serializers.CharField(max_length=20)
```

```python
# signin/services.py — add
from django.utils import timezone
from django.db import transaction
from .id_generation import get_or_assign_permanent_student_id


def register_step3(*, registration_id, total_amount, registration_fee_paying, consent_policy_version):
    if total_amount < 0 or registration_fee_paying < 0:
        raise InvalidFeeAmounts("Amounts cannot be negative.")
    if registration_fee_paying > total_amount:
        raise InvalidFeeAmounts("Registration fee paying cannot exceed the total amount.")

    reg = StudentRegistration.objects.select_related("batch_type_ref", "user").get(pk=registration_id, status="Draft")

    with transaction.atomic():
        reg.student_id = get_or_assign_permanent_student_id(reg.user, reg.batch_type_ref)
        reg.total_fee = total_amount
        reg.balance_fee = total_amount - registration_fee_paying
        reg.consent_timestamp = timezone.now()
        reg.consent_policy_version = consent_policy_version

        if total_amount == 0:
            reg.paid_fee = 0
            reg.status = "Approved"
            reg.save()
        else:
            reg.paid_fee = 0  # only admin-approved Payments count toward paid_fee — see Payment.save()
            reg.status = "Pending"
            reg.save()
            Payment.objects.create(
                student_registration=reg, amount=registration_fee_paying,
                status="pending", remarks="Initial registration payment.",
            )

    return {"student_id": reg.student_id, "status": reg.status}
```

```python
# signin/views.py — add
class RegisterStep3View(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "registration"

    def post(self, request):
        from .serializers import Step3Serializer
        from .services import register_step3
        from .exceptions import InvalidFeeAmounts
        serializer = Step3Serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = register_step3(**serializer.validated_data)
        except InvalidFeeAmounts as e:
            return Response({"status": "error", "error": {"message": str(e)}}, status=400)
        return Response({"status": "success", "data": result})
```

```python
# signin/urls.py — add
path("step3/", RegisterStep3View.as_view(), name="register-step3"),
```

- [ ] **Step 4: Run, verify pass**

```bash
python3.11 -m pytest signin/tests/test_services_step3.py -v
```

- [ ] **Step 5: Run the full backend suite to catch regressions**

```bash
python3.11 -m pytest -v
```

- [ ] **Step 6: Commit**

```bash
git add signin/serializers.py signin/services.py signin/views.py signin/urls.py signin/exceptions.py signin/tests/test_services_step3.py
git commit -m "feat(signin): step 3 — validated fee declaration, consent record, Student ID issuance"
```

---

## Chunk 4: Campus Crew Unification

### Task 4.1: Link student-type Campus Crew entries to the unified identity

**Files:**
- Modify: `algonex-backend/programs/models.py` (`CampusCrewRegistration`)
- Modify: `algonex-backend/programs/views.py` (`CampusCrewRegisterView`)
- Modify: `algonex-frontend/src/pages/programs/CampusCrewRegistrationPage.jsx`

- [ ] **Step 1: Add the link field**

```python
# programs/models.py — CampusCrewRegistration, add
student_registration = models.ForeignKey(
    "signin.StudentRegistration", on_delete=models.SET_NULL, null=True, blank=True,
    related_name="campus_crew_entries",
)
```

```bash
python3.11 manage.py makemigrations programs
```

- [ ] **Step 2: Decide the UI path (no new backend endpoint needed)**

Per Decision 2: Campus Crew *student* sign-ups go through the same `register/step1→2→3` flow with `batch_type_code=CREW` preselected, not the standalone `/campus-crew/register/` endpoint. Update `CampusCrewRegistrationPage.jsx`'s "I'm a student" path to deep-link into `RegisterPage.jsx` (e.g. `/register?batchType=CREW`) instead of posting to `CampusCrewStudentSerializer`. The "I'm a college" path (`registration_type="college"`) is unaffected — it keeps posting to the existing `CampusCrewRegisterView` unchanged, since college inquiries are leads, not students.

- [ ] **Step 3: Backfill the link when a CREW registration completes**

```python
# signin/services.py — register_step3, inside the `with transaction.atomic():` block, after reg.save() for the Approved/Pending branches:
if reg.batch_type_ref.code == "CREW":
    from programs.models import CampusCrewRegistration
    import secrets
    CampusCrewRegistration.objects.get_or_create(
        student_registration=reg,
        defaults={
            "registration_type": "student",
            "full_name": reg.full_name,
            "email": reg.email,
            "phone": reg.phone,
            "college_name": reg.college_name,
            "department": reg.branch,
            "status": "reviewed",
        },
    )
```

(This keeps the existing `CampusCrewAdminViewSet` dashboard populated without duplicating its own `reference_id` generation — `CampusCrewRegistration.save()` already mints one when absent.)

- [ ] **Step 4: Test**

```python
# programs/tests/test_models.py — add
def test_crew_registration_backfills_campus_crew_entry(spark_batch_type):
    # uses the same fixtures as test_services_step3.py's crew_registration — adapt as needed
    ...
```

- [ ] **Step 5: Commit**

```bash
git add programs/models.py programs/migrations/ signin/services.py ../algonex-frontend/src/pages/programs/CampusCrewRegistrationPage.jsx
git commit -m "feat(programs): fold Campus Crew student sign-ups into the unified Student ID system"
```

---

## Chunk 5: Admin Wiring

### Task 5.1: Surface `batch_type_ref` in the existing admin

**Files:**
- Modify: `algonex-backend/signin/admin.py`

- [ ] **Step 1: Update `StudentRegistrationAdmin`**

```python
# signin/admin.py — StudentRegistrationAdmin
list_display = [
    "student_id", "crue_id", "full_name", "email", "phone", "parent_phone",
    "batch_type_ref", "course_selected", "total_fee", "paid_fee", "balance_fee",
    "registration_date", "status",
]
list_filter = ["batch_type_ref", "status"]
autocomplete_fields = ["batch_type_ref"]  # requires BatchTypeAdmin.search_fields, already set in Task 1.1
readonly_fields = ["registration_date", "balance_fee", "student_id", "crue_id", "consent_timestamp", "consent_policy_version"]
```

Add `"batch_type_ref"` and the consent fields into the existing `fieldsets` tuple (the "Course / Training Information" and "System Meta" sections respectively) — don't restructure the fieldsets, just extend the two relevant tuples.

- [ ] **Step 2: Manual check**

Run: `python3.11 manage.py runserver`, open `/admin/signin/studentregistration/`, confirm the new column and filter render without error.

- [ ] **Step 3: Commit**

```bash
git add signin/admin.py
git commit -m "feat(signin): surface batch type in the Django admin"
```

---

## Chunk 6: Frontend Registration Wizard

### Task 6.1: Finish `RegisterPage.jsx` (Steps 1–3) and wire it in

**Files:**
- Modify: `algonex-frontend/src/pages/auth/RegisterPage.jsx`
- Modify: `algonex-frontend/src/api/registration.js`
- Modify: `algonex-frontend/src/App.jsx`
- Delete: `algonex-frontend/src/pages/auth/registration-form/` (entire directory)

- [ ] **Step 1: Extend the API client**

```javascript
// algonex-frontend/src/api/registration.js
import apiClient from "./client";

export const registrationAPI = {
  step1(data) {
    return apiClient.post("/register/step1/", data);
  },
  requestOtp(email) {
    return apiClient.post("/register/request-otp/", { email });
  },
  verifyOtp(data) {
    return apiClient.post("/register/verify-otp/", data);
  },
  step2(data) {
    return apiClient.post("/register/step2/", data);
  },
  step3(data) {
    return apiClient.post("/register/step3/", data);
  },
};
```

- [ ] **Step 2: Rework `RegisterPage.jsx`**

This is the bulk of the frontend work and depends on the exact current shape of the component (read it in full before editing — it already has a `Steps` shell and Step 1/2 forms wired to the old serializers). Required changes, in order:

1. On mount, call `programsAPI.batchTypes()` and populate a `Select` for "Registration Type" (batch type) in Step 2, replacing the old hardcoded `INTEREST_CATEGORIES` constant.
2. Drive Step 2's conditional fields off the selected batch type's `requires_program`: when `true`, fetch `programsAPI.list({ batch_type: code })` and show a Program `Select`; when `false`, show no program picker (Campus Crew's own interest fields can be added later if the business wants them — Decision 2 only asked for identity unification, not porting every Campus Crew form field into this wizard).
3. Remove the `password` field from the Step 1 form entirely.
4. After Step 1 submits, if the response has `requires_verification: true`, show an inline OTP sub-step: call `registrationAPI.requestOtp(email)`, collect the 6-digit code, call `registrationAPI.verifyOtp({ email, otp_code })`, store the returned `verification_token` in component state and include it in the Step 2 payload.
5. Add a Step 3 form: `total_amount`, `registration_fee_paying` number inputs with client-side mirrors of the backend validation (fee ≤ total, no negatives — the backend is still the source of truth), a read-only computed balance, a "Why do you want to join ALGONEX?" textarea (already present from Step 2 per the TRD — confirm it isn't duplicated), and a Terms & Conditions checkbox that sends `consent_policy_version` (a constant for now, e.g. `"2026.1"`, matching whatever string the current Privacy Policy page uses — check `src/pages/legal/` or similar before hardcoding, and reuse their version marker, not a new one).
6. On Step 3 success, show the returned `student_id` prominently (TRD: "Student ID must be prominent and easy to copy").
7. Skip rendering the fee fields at all when `register_step2`'s response had `requires_fee_step: false` (free program) — go straight from Step 2 to a step-3 call with `total_amount=0, registration_fee_paying=0`.

- [ ] **Step 3: Wire the route, delete the legacy app**

```javascript
// algonex-frontend/src/App.jsx
// Replace:
// import RegisterPage from './pages/auth/registration-form/App';
// With:
import RegisterPage from './pages/auth/RegisterPage';
```

```bash
cd algonex-frontend
git rm -r src/pages/auth/registration-form
```

- [ ] **Step 4: Manual verification (UI — no automated test harness for this flow exists yet in this repo; don't invent one for a single page, follow existing convention)**

```bash
npm run dev
```
Then in a browser:
- Complete Step 1 with a brand-new email → confirm no password field appears, Step 2 loads.
- Select "ALGONEX-SPARK" → confirm a Program dropdown appears; select "Campus Crew" → confirm it does not.
- Complete Step 3 with a free program → confirm it skips straight to a success screen showing a `26...` or `27...`-format Student ID, no payment fields shown.
- Complete Step 3 with a paid program, fee paying > total → confirm an inline validation error, not a silent clamp.
- Re-submit Step 1 with the same already-registered email → confirm the OTP sub-step appears and blocks Step 2 until verified.

- [ ] **Step 5: Commit**

```bash
git add src/pages/auth/RegisterPage.jsx src/api/registration.js src/App.jsx
git rm -r src/pages/auth/registration-form
git commit -m "feat(frontend): finish 3-step TRD registration wizard, retire legacy registration page"
```

---

## Out-of-plan follow-ups (for your own backlog, not this plan)

- Pop `git stash@{0}` ("WIP: course progress/certificates feature") once this lands, rebase its `courses` migration against Task 3.4's.
- Wire `request_step1_otp`'s email delivery to whatever mailer sends `PasswordResetOTP` emails today (`accounts` app) instead of the TODO stub in Task 3.2 — same pattern, just a second template.
- `VerifyCrueIdView` (referenced from `signin/urls.py` and `config/urls.py` as `verify-crue-id`/`verify-student-id`) was not touched by this plan — confirm it still returns sensible results once `crue_id` stops being assigned to new registrations (it only ever reads existing records, so it should be unaffected, but verify once Phase 1 is live).
- Phase 2 will add the `audit_logs` table and real admin-correction tracking — this plan's admin changes (Task 5.1) deliberately don't attempt a lightweight substitute.
