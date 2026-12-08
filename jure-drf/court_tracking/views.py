from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.utils import NumericPagination, get_user_cabinet

from .models import CourtFieldProposal, CourtTracking
from .permissions import CourtTrackingAccess
from .serializers import (
    CourtFieldProposalSerializer,
    CourtProcedureSerializer,
    CourtSnapshotSerializer,
    CourtSyncLogSerializer,
    CourtTrackingSerializer,
    ManualEntrySerializer,
)
from .services import (
    CourtTrackingError,
    accept_proposal,
    log_tracking_change,
    record_manual_entry,
    reject_proposal,
    run_sync,
)


def _outcome_payload(outcome) -> dict:
    return {
        "result": outcome.result,
        "message": outcome.message,
        "error_category": outcome.error_category,
        "changes_detected": outcome.changes_detected,
        "records_retrieved": outcome.records_retrieved,
        "snapshot_id": outcome.snapshot_id,
        "log_id": outcome.log_id,
        "confirms_no_developments": False,
    }


class CourtTrackingViewSet(
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.ListModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = CourtTrackingSerializer
    permission_classes = [IsAuthenticated, CourtTrackingAccess]
    pagination_class = NumericPagination
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        cabinet = get_user_cabinet(self.request.user)
        if cabinet is None:
            return CourtTracking.objects.none()
        queryset = CourtTracking.objects.filter(case__cabinet=cabinet).select_related(
            "case",
            "created_by"
        )
        case_id = self.request.query_params.get("case")
        if case_id:
            queryset = queryset.filter(case_id=case_id)
        return queryset

    def perform_create(self, serializer):
        tracking = serializer.save()
        log_tracking_change(
            tracking.case,
            self.request.user,
            "court_tracking_created",
            "Connected the matter to Mahakim for manual verification.",
            new_value={"tracking_id": tracking.id, "provider": tracking.provider},
        )

    def perform_update(self, serializer):
        tracking = serializer.save()
        log_tracking_change(
            tracking.case,
            self.request.user,
            "court_tracking_updated",
            "Updated the Mahakim tracking connection.",
            new_value={"tracking_id": tracking.id, "is_enabled": tracking.is_enabled},
        )

    def _owned(self, request, pk) -> CourtTracking:
        cabinet = get_user_cabinet(request.user)
        if cabinet is None:
            raise PermissionDenied("User has no cabinet.")
        return get_object_or_404(
            CourtTracking.objects.select_related("case", "created_by"),
            pk=pk,
            case__cabinet=cabinet,
        )

    @action(detail=True, methods=["post"])
    def sync(self, request, pk=None):
        tracking = self._owned(request, pk)
        try:
            outcome = run_sync(tracking, request.user)
        except CourtTrackingError as exc:
            return Response({"code": exc.code, "detail": exc.message}, status=exc.status_code)
        tracking.refresh_from_db()
        return Response(
            {**_outcome_payload(outcome), "tracking": CourtTrackingSerializer(tracking).data},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="manual-entry")
    def manual_entry(self, request, pk=None):
        tracking = self._owned(request, pk)
        form = ManualEntrySerializer(data=request.data)
        form.is_valid(raise_exception=True)
        try:
            outcome = record_manual_entry(tracking, form.validated_data, request.user)
        except CourtTrackingError as exc:
            return Response({"code": exc.code, "detail": exc.message}, status=exc.status_code)
        tracking.refresh_from_db()
        body = _outcome_payload(outcome)
        body["tracking"] = CourtTrackingSerializer(tracking).data
        if outcome.snapshot_id:
            snapshot = tracking.snapshots.get(pk=outcome.snapshot_id)
            body["snapshot"] = CourtSnapshotSerializer(snapshot).data
            body["verified_by"] = snapshot.verified_by_id
            body["verified_at"] = snapshot.verified_at
            body["source_kind"] = snapshot.source_kind
        return Response(body, status=status.HTTP_200_OK)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        tracking = self._owned(request, pk)
        rows = tracking.snapshots.all()
        page = self.paginate_queryset(rows)
        serializer = CourtSnapshotSerializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    @action(detail=True, methods=["get"])
    def procedures(self, request, pk=None):
        tracking = self._owned(request, pk)
        rows = tracking.procedures.all()
        page = self.paginate_queryset(rows)
        serializer = CourtProcedureSerializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    @action(detail=True, methods=["get"], url_path="sync-logs")
    def sync_logs(self, request, pk=None):
        tracking = self._owned(request, pk)
        rows = tracking.sync_logs.all()
        page = self.paginate_queryset(rows)
        serializer = CourtSyncLogSerializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    @action(detail=True, methods=["get"])
    def proposals(self, request, pk=None):
        tracking = self._owned(request, pk)
        rows = tracking.proposals.all()
        status_filter = request.query_params.get("status")
        if status_filter:
            rows = rows.filter(status=status_filter)
        page = self.paginate_queryset(rows)
        serializer = CourtFieldProposalSerializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    @action(
        detail=True,
        methods=["post"],
        url_path=r"proposals/(?P<proposal_id>[0-9]+)/accept",
    )
    def accept_proposal(self, request, pk=None, proposal_id=None):
        tracking = self._owned(request, pk)
        proposal = get_object_or_404(CourtFieldProposal, pk=proposal_id, tracking=tracking)
        try:
            proposal = accept_proposal(proposal, request.user)
        except CourtTrackingError as exc:
            proposal.refresh_from_db()
            return Response(
                {
                    "code": exc.code,
                    "detail": exc.message,
                    "proposal": CourtFieldProposalSerializer(proposal).data,
                },
                status=exc.status_code,
            )
        case = tracking.case
        case.refresh_from_db(fields=["case_specific_data", "status"])
        return Response(
            {
                "proposal": CourtFieldProposalSerializer(proposal).data,
                "case_specific_data": case.case_specific_data,
                "status": case.status,
            }
        )

    @action(
        detail=True,
        methods=["post"],
        url_path=r"proposals/(?P<proposal_id>[0-9]+)/reject",
    )
    def reject_proposal(self, request, pk=None, proposal_id=None):
        tracking = self._owned(request, pk)
        proposal = get_object_or_404(CourtFieldProposal, pk=proposal_id, tracking=tracking)
        before = dict(tracking.case.case_specific_data or {})
        try:
            proposal = reject_proposal(proposal, request.user)
        except CourtTrackingError as exc:
            return Response({"code": exc.code, "detail": exc.message}, status=exc.status_code)
        tracking.case.refresh_from_db(fields=["case_specific_data", "status"])
        if tracking.case.case_specific_data != before:
            return Response({"detail": "Rejection must not change the matter."}, status=500)
        return Response({"proposal": CourtFieldProposalSerializer(proposal).data})
