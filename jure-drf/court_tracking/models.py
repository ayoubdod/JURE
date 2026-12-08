"""External court-tracking records. Litigation itself stays on cases.Case."""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils.translation import gettext_lazy as _
from django_extensions.db.models import TimeStampedModel


class CourtTracking(TimeStampedModel):
    """One external tracking connection for one litigation case."""

    class Provider(models.TextChoices):
        MAHAKIM = "MAHAKIM", "MAHAKIM"

    class TrackingStatus(models.TextChoices):
        NOT_CONFIGURED = "NOT_CONFIGURED", _("NOT_CONFIGURED")
        MANUAL_REQUIRED = "MANUAL_REQUIRED", _("MANUAL_REQUIRED")
        DISABLED = "DISABLED", _("DISABLED")

    case = models.ForeignKey(
        "cases.Case",
        on_delete=models.CASCADE,
        related_name="court_trackings",
    )
    provider = models.CharField(
        max_length=32,
        choices=Provider.choices,
        default=Provider.MAHAKIM,
        db_index=True,
    )
    external_case_number = models.CharField(max_length=120)
    court_reference = models.CharField(max_length=120, blank=True, default="")
    court_name = models.CharField(max_length=255, blank=True, default="")
    jurisdiction = models.CharField(max_length=64, blank=True, default="")
    city = models.CharField(max_length=120, blank=True, default="")
    is_enabled = models.BooleanField(default=True)
    tracking_status = models.CharField(
        max_length=32,
        choices=TrackingStatus.choices,
        default=TrackingStatus.MANUAL_REQUIRED,
        db_index=True,
    )
    last_synced_at = models.DateTimeField(null=True, blank=True)
    last_successful_sync_at = models.DateTimeField(null=True, blank=True)
    next_sync_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=500, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="court_trackings_created",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["case", "provider"],
                name="uniq_court_tracking_case_provider",
            ),
        ]
        indexes = [
            models.Index(fields=["provider", "is_enabled"]),
        ]
        ordering = ["-id"]

    def __str__(self) -> str:
        return f"{self.provider} {self.external_case_number} (case {self.case_id})"


class CourtSnapshot(models.Model):
    """Immutable record of one verified retrieval. Never updated in place."""

    class RetrievalStatus(models.TextChoices):
        SUCCESS = "SUCCESS", _("SUCCESS")
        FAILED = "FAILED", _("FAILED")
        MANUAL_REQUIRED = "MANUAL_REQUIRED", _("MANUAL_REQUIRED")
        NOT_CONFIGURED = "NOT_CONFIGURED", _("NOT_CONFIGURED")

    class SourceKind(models.TextChoices):
        MANUAL_VERIFICATION = "MANUAL_VERIFICATION", _("MANUAL_VERIFICATION")
        EXTERNAL_RETRIEVAL = "EXTERNAL_RETRIEVAL", _("EXTERNAL_RETRIEVAL")

    tracking = models.ForeignKey(
        CourtTracking,
        on_delete=models.CASCADE,
        related_name="snapshots",
    )
    retrieved_at = models.DateTimeField(db_index=True)
    normalized_data = models.JSONField(default=dict)
    comparison = models.JSONField(default=dict, blank=True)
    source_reference = models.CharField(max_length=255, blank=True, default="")
    content_hash = models.CharField(max_length=64, db_index=True)
    retrieval_status = models.CharField(
        max_length=32,
        choices=RetrievalStatus.choices,
        default=RetrievalStatus.SUCCESS,
    )
    source_kind = models.CharField(
        max_length=32,
        choices=SourceKind.choices,
        default=SourceKind.MANUAL_VERIFICATION,
    )
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="court_snapshots_verified",
    )
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-retrieved_at", "-id"]
        indexes = [
            models.Index(fields=["tracking", "retrieval_status", "retrieved_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValidationError(_("Court snapshots are immutable."))
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError(_("Court snapshots cannot be deleted."))

    def __str__(self) -> str:
        return f"snapshot {self.pk} {self.retrieval_status}"


class CourtProcedure(TimeStampedModel):
    """Normalized procedural event. Content is frozen after insert."""

    class EventType(models.TextChoices):
        REGISTRATION = "REGISTRATION", _("REGISTRATION")
        HEARING = "HEARING", _("HEARING")
        POSTPONEMENT = "POSTPONEMENT", _("POSTPONEMENT")
        PROCEDURAL_ACTION = "PROCEDURAL_ACTION", _("PROCEDURAL_ACTION")
        DECISION = "DECISION", _("DECISION")
        JUDGMENT = "JUDGMENT", _("JUDGMENT")
        OTHER = "OTHER", _("OTHER")

    class VerificationStatus(models.TextChoices):
        DETECTED = "DETECTED", _("DETECTED")
        PROPOSED = "PROPOSED", _("PROPOSED")
        ACCEPTED = "ACCEPTED", _("ACCEPTED")
        REJECTED = "REJECTED", _("REJECTED")

    _FROZEN = (
        "event_type",
        "description",
        "event_date",
        "hearing_date",
        "external_event_id",
        "fingerprint",
        "source_reference",
    )

    tracking = models.ForeignKey(
        CourtTracking,
        on_delete=models.CASCADE,
        related_name="procedures",
    )
    snapshot = models.ForeignKey(
        CourtSnapshot,
        on_delete=models.PROTECT,
        related_name="procedures",
    )
    previous = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="revisions",
    )
    external_event_id = models.CharField(max_length=120, blank=True, default="")
    fingerprint = models.CharField(max_length=64)
    event_type = models.CharField(max_length=32, choices=EventType.choices)
    description = models.TextField()
    event_date = models.DateField(null=True, blank=True)
    hearing_date = models.DateField(null=True, blank=True)
    source_reference = models.CharField(max_length=255, blank=True, default="")
    first_detected_at = models.DateTimeField()
    verification_status = models.CharField(
        max_length=16,
        choices=VerificationStatus.choices,
        default=VerificationStatus.DETECTED,
    )
    is_current = models.BooleanField(default=True)

    class Meta:
        ordering = ["-event_date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["tracking", "fingerprint"],
                name="uniq_court_procedure_fingerprint",
            ),
        ]
        indexes = [
            models.Index(fields=["tracking", "is_current"]),
            models.Index(fields=["tracking", "external_event_id"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk:
            previous = CourtProcedure.objects.get(pk=self.pk)
            for field in self._FROZEN:
                if getattr(previous, field) != getattr(self, field):
                    raise ValidationError(_("Procedural event content cannot be rewritten."))
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError(_("Procedural events cannot be deleted."))

    def __str__(self) -> str:
        return f"{self.event_type} {self.fingerprint[:8]}"


class CourtSyncLog(models.Model):
    """One synchronization attempt. A failure is not 'no court news'."""

    class Result(models.TextChoices):
        SUCCESS = "SUCCESS", _("SUCCESS")
        FAILED = "FAILED", _("FAILED")
        MANUAL_REQUIRED = "MANUAL_REQUIRED", _("MANUAL_REQUIRED")
        NOT_CONFIGURED = "NOT_CONFIGURED", _("NOT_CONFIGURED")

    class ErrorCategory(models.TextChoices):
        NONE = "NONE", _("NONE")
        NOT_CONFIGURED = "NOT_CONFIGURED", _("NOT_CONFIGURED")
        MANUAL_REQUIRED = "MANUAL_REQUIRED", _("MANUAL_REQUIRED")
        VALIDATION = "VALIDATION", _("VALIDATION")
        PROVIDER = "PROVIDER", _("PROVIDER")
        INTERNAL = "INTERNAL", _("INTERNAL")

    class Mode(models.TextChoices):
        MANUAL = "MANUAL", _("MANUAL")
        AUTOMATIC = "AUTOMATIC", _("AUTOMATIC")

    tracking = models.ForeignKey(
        CourtTracking,
        on_delete=models.CASCADE,
        related_name="sync_logs",
    )
    started_at = models.DateTimeField()
    completed_at = models.DateTimeField(null=True, blank=True)
    result = models.CharField(max_length=32, choices=Result.choices)
    error_category = models.CharField(
        max_length=32,
        choices=ErrorCategory.choices,
        default=ErrorCategory.NONE,
    )
    http_status = models.PositiveSmallIntegerField(null=True, blank=True)
    records_retrieved = models.PositiveIntegerField(default=0)
    changes_detected = models.PositiveIntegerField(default=0)
    retry_count = models.PositiveIntegerField(default=0)
    diagnostic = models.CharField(max_length=500, blank=True, default="")
    mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.MANUAL)
    triggered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="court_syncs_triggered",
    )
    confirms_no_developments = models.BooleanField(default=False)

    class Meta:
        ordering = ["-started_at", "-id"]
        indexes = [
            models.Index(fields=["tracking", "started_at"]),
        ]

    def __str__(self) -> str:
        return f"sync {self.pk} {self.result}"


class CourtFieldProposal(TimeStampedModel):
    """Suggested change to lawyer-owned case data. Never applied until accepted."""

    class Status(models.TextChoices):
        PENDING = "PENDING", _("PENDING")
        ACCEPTED = "ACCEPTED", _("ACCEPTED")
        REJECTED = "REJECTED", _("REJECTED")
        CONFLICT = "CONFLICT", _("CONFLICT")

    class ApplyPolicy(models.TextChoices):
        PROPOSE_UPDATE = "PROPOSE_UPDATE", _("PROPOSE_UPDATE")
        COMPARE_ONLY = "COMPARE_ONLY", _("COMPARE_ONLY")

    class FieldKey(models.TextChoices):
        NEXT_HEARING_DATE = "nextHearingDate", _("nextHearingDate")
        COURT_CASE_NUMBER = "courtCaseNumber", _("courtCaseNumber")
        COURT = "court", _("court")
        JUDGE_NAME = "judgeName", _("judgeName")
        FILING_DATE = "filingDate", _("filingDate")

    tracking = models.ForeignKey(
        CourtTracking,
        on_delete=models.CASCADE,
        related_name="proposals",
    )
    snapshot = models.ForeignKey(
        CourtSnapshot,
        on_delete=models.PROTECT,
        related_name="proposals",
    )
    procedure = models.ForeignKey(
        CourtProcedure,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="proposals",
    )
    field_key = models.CharField(max_length=64, choices=FieldKey.choices)
    current_value = models.CharField(max_length=255, blank=True, default="")
    proposed_value = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    apply_policy = models.CharField(
        max_length=32,
        choices=ApplyPolicy.choices,
        default=ApplyPolicy.COMPARE_ONLY,
    )
    reason = models.CharField(max_length=64, blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="court_proposals_decided",
    )
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created", "-id"]
        indexes = [
            models.Index(fields=["tracking", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.field_key} {self.status}"


class CourtNotice(models.Model):
    """Idempotency key so one detected change notifies a recipient only once."""

    tracking = models.ForeignKey(
        CourtTracking,
        on_delete=models.CASCADE,
        related_name="notices",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="court_notices",
    )
    fingerprint = models.CharField(max_length=128)
    notification = models.ForeignKey(
        "notifications.Notification",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="court_notices",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tracking", "recipient", "fingerprint"],
                name="uniq_court_notice_fingerprint",
            ),
        ]
