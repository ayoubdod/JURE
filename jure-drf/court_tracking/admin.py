from django.contrib import admin

from .models import CourtFieldProposal, CourtProcedure, CourtSnapshot, CourtSyncLog, CourtTracking


@admin.register(CourtTracking)
class CourtTrackingAdmin(admin.ModelAdmin):
    list_display = ("id", "case", "provider", "external_case_number", "tracking_status", "is_enabled")
    list_filter = ("provider", "tracking_status", "is_enabled")
    search_fields = ("external_case_number", "case__reference", "case__title")


@admin.register(CourtSnapshot)
class CourtSnapshotAdmin(admin.ModelAdmin):
    list_display = ("id", "tracking", "retrieval_status", "source_kind", "retrieved_at", "verified_by")
    readonly_fields = [field.name for field in CourtSnapshot._meta.fields]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CourtProcedure)
class CourtProcedureAdmin(admin.ModelAdmin):
    list_display = ("id", "tracking", "event_type", "event_date", "is_current", "verification_status")
    readonly_fields = (
        "tracking",
        "snapshot",
        "previous",
        "external_event_id",
        "fingerprint",
        "event_type",
        "description",
        "event_date",
        "hearing_date",
        "source_reference",
        "first_detected_at",
    )

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CourtSyncLog)
class CourtSyncLogAdmin(admin.ModelAdmin):
    list_display = ("id", "tracking", "result", "error_category", "started_at", "changes_detected")
    readonly_fields = [field.name for field in CourtSyncLog._meta.fields]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CourtFieldProposal)
class CourtFieldProposalAdmin(admin.ModelAdmin):
    list_display = ("id", "tracking", "field_key", "status", "apply_policy")
    list_filter = ("status", "apply_policy", "field_key")
