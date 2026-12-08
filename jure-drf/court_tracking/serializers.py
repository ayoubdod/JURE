from django.utils import timezone
from rest_framework import serializers

from cases.models import Case
from core.utils import get_user_cabinet

from .models import (
    CourtFieldProposal,
    CourtProcedure,
    CourtSnapshot,
    CourtSyncLog,
    CourtTracking,
)


class _UserBriefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    first_name = serializers.CharField()
    last_name = serializers.CharField()


class CourtTrackingSerializer(serializers.ModelSerializer):
    created_at = serializers.DateTimeField(source="created", read_only=True)
    updated_at = serializers.DateTimeField(source="modified", read_only=True)
    created_by = _UserBriefSerializer(read_only=True)
    case = serializers.PrimaryKeyRelatedField(queryset=Case.objects.all())

    class Meta:
        model = CourtTracking
        fields = [
            "id",
            "case",
            "provider",
            "external_case_number",
            "court_reference",
            "court_name",
            "jurisdiction",
            "city",
            "is_enabled",
            "tracking_status",
            "last_synced_at",
            "last_successful_sync_at",
            "next_sync_at",
            "last_error",
            "created_by",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "provider",
            "tracking_status",
            "last_synced_at",
            "last_successful_sync_at",
            "next_sync_at",
            "last_error",
            "created_by",
            "created_at",
            "updated_at",
        ]

    def validate_case(self, case):
        request = self.context.get("request")
        cabinet = get_user_cabinet(request.user) if request else None
        if cabinet is None or case.cabinet_id != cabinet.id:
            raise serializers.ValidationError("Case not found.")
        if case.case_type != Case.CaseType.LITIGATION:
            raise serializers.ValidationError("Only a litigation matter can be connected.")
        return case

    def validate_external_case_number(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("The court case number is required.")
        return cleaned

    def validate(self, attrs):
        case = attrs.get("case") or getattr(self.instance, "case", None)
        provider = CourtTracking.Provider.MAHAKIM
        if self.instance is None and case is not None:
            if CourtTracking.objects.filter(case=case, provider=provider).exists():
                raise serializers.ValidationError(
                    {"case": "This matter already has a Mahakim tracking connection."}
                )
        return attrs

    def _status_for(self, *, is_enabled: bool, external_case_number: str) -> str:
        if not (external_case_number or "").strip():
            return CourtTracking.TrackingStatus.NOT_CONFIGURED
        if not is_enabled:
            return CourtTracking.TrackingStatus.DISABLED
        return CourtTracking.TrackingStatus.MANUAL_REQUIRED

    def create(self, validated_data):
        validated_data["provider"] = CourtTracking.Provider.MAHAKIM
        validated_data["tracking_status"] = self._status_for(
            is_enabled=validated_data.get("is_enabled", True),
            external_case_number=validated_data.get("external_case_number", ""),
        )
        validated_data["created_by"] = self.context["request"].user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("case", None)
        validated_data.pop("provider", None)
        instance = super().update(instance, validated_data)
        instance.tracking_status = self._status_for(
            is_enabled=instance.is_enabled,
            external_case_number=instance.external_case_number,
        )
        instance.save(update_fields=["tracking_status", "modified"])
        return instance


class CourtSnapshotSerializer(serializers.ModelSerializer):
    verified_by = _UserBriefSerializer(read_only=True)

    class Meta:
        model = CourtSnapshot
        fields = [
            "id",
            "retrieved_at",
            "normalized_data",
            "comparison",
            "source_reference",
            "content_hash",
            "retrieval_status",
            "source_kind",
            "verified_by",
            "verified_at",
        ]


class CourtProcedureSerializer(serializers.ModelSerializer):
    class Meta:
        model = CourtProcedure
        fields = [
            "id",
            "external_event_id",
            "fingerprint",
            "event_type",
            "description",
            "event_date",
            "hearing_date",
            "source_reference",
            "first_detected_at",
            "verification_status",
            "is_current",
            "snapshot",
            "previous",
        ]


class CourtSyncLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = CourtSyncLog
        fields = [
            "id",
            "started_at",
            "completed_at",
            "result",
            "error_category",
            "http_status",
            "records_retrieved",
            "changes_detected",
            "retry_count",
            "diagnostic",
            "mode",
            "confirms_no_developments",
        ]


class CourtFieldProposalSerializer(serializers.ModelSerializer):
    class Meta:
        model = CourtFieldProposal
        fields = [
            "id",
            "field_key",
            "current_value",
            "proposed_value",
            "status",
            "apply_policy",
            "reason",
            "snapshot",
            "procedure",
            "decided_at",
            "created",
        ]


class ManualEntrySerializer(serializers.Serializer):
    source_reference = serializers.CharField(required=False, allow_blank=True, max_length=255)
    external_case_number = serializers.CharField(required=False, allow_blank=True, max_length=120)
    court_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    court_reference = serializers.CharField(required=False, allow_blank=True, max_length=120)
    jurisdiction = serializers.CharField(required=False, allow_blank=True, max_length=64)
    city = serializers.CharField(required=False, allow_blank=True, max_length=120)
    judge_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    filing_date = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    next_hearing_date = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    procedures = serializers.ListField(child=serializers.DictField(), required=False)

    def validate(self, attrs):
        verified_at = timezone.now()
        attrs["verified_at"] = verified_at
        return attrs
