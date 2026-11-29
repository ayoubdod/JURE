from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.paginator import EmptyPage, Paginator
from django.shortcuts import get_object_or_404
from rest_framework import parsers, permissions, response, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.views import APIView

from cases.models import Case, CaseAttachment
from consultations.models import ConsultationAttachment, ConsultationRequest
from consultations.permissions import (
    CanManageConsultationRequests,
    IsPortalClient,
    is_cabinet_staff,
    is_portal_client,
)
from consultations.serializers import (
    AssignLawyerSerializer,
    CommentCreateSerializer,
    ConsultationAttachmentSerializer,
    ConsultationCommentSerializer,
    ConsultationRequestCreateSerializer,
    ConsultationRequestListSerializer,
    ConsultationRequestSerializer,
    DeclineSerializer,
    ScheduleConsultationSerializer,
    StatusChangeSerializer,
)
from consultations.services.scheduling import schedule_consultation
from consultations.services.workflow import (
    add_comment,
    assign_lawyer,
    change_status,
    confirm_consultation,
    create_consultation_request,
    decline_consultation,
)
from consultations.services.workspace import WORKSPACE_STAGES, stage_counts, workspace_feed
from core.downloads import absolute_api_url, serve_file_field
from core.uploads import validate_safe_upload_extension
from core.utils import NumericPagination, get_user_cabinet
from consultations.activity import log_consultation_request_activity
from consultations.models import ConsultationEvent
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_datetime

User = get_user_model()


class ConsultationWorkspaceView(APIView):
    """Cabinet-only unified feed. Kept outside the ViewSet so `workspace` is never a pk."""

    permission_classes = [permissions.IsAuthenticated, CanManageConsultationRequests]

    def get(self, request):
        stage = (request.query_params.get("stage") or "all").strip() or "all"
        if stage != "all" and stage not in WORKSPACE_STAGES:
            raise ValidationError({"stage": "Invalid stage."})
        search = request.query_params.get("search") or request.query_params.get("q") or ""
        items = workspace_feed(get_user_cabinet(request.user), search=search)
        counts = stage_counts(items)
        if stage != "all":
            items = [item for item in items if item["stage"] == stage]

        paginator = NumericPagination()
        page_size = paginator.get_page_size(request) or NumericPagination.page_size
        try:
            page_number = int(request.query_params.get("page") or 1)
        except (TypeError, ValueError):
            page_number = 1
        if page_number < 1:
            page_number = 1
        pager = Paginator(items, page_size)
        try:
            page = pager.page(page_number)
            results = list(page.object_list)
            current = page.number
            nxt = page.next_page_number() if page.has_next() else None
            prev = page.previous_page_number() if page.has_previous() else None
        except EmptyPage:
            results = []
            current = page_number
            nxt = None
            prev = pager.num_pages or None
        return response.Response(
            {
                "count": pager.count,
                "last_page": pager.num_pages,
                "page_size": page_size,
                "page": current,
                "next": nxt,
                "previous": prev,
                "stageCounts": counts,
                "results": results,
            }
        )


def _validation_error(exc: DjangoValidationError):
    if hasattr(exc, "message_dict"):
        raise ValidationError(exc.message_dict)
    if hasattr(exc, "messages"):
        raise ValidationError(exc.messages)
    raise ValidationError(str(exc))


class ConsultationRequestViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        if self.action == "create":
            return [permissions.IsAuthenticated(), IsPortalClient()]
        if self.action in ("list", "retrieve"):
            return [permissions.IsAuthenticated()]
        if self.action in ("comments", "attachments", "download_attachment"):
            return [permissions.IsAuthenticated()]
        # Staff mutations
        return [permissions.IsAuthenticated(), CanManageConsultationRequests()]

    def get_queryset(self):
        user = self.request.user
        qs = ConsultationRequest.objects.select_related(
            "client",
            "assigned_lawyer",
            "related_case",
            "cabinet",
            "conversation",
            "consultation_case",
        ).prefetch_related("comments__author", "events__actor", "attachments__uploaded_by")

        if is_portal_client(user):
            return qs.filter(client=user, cabinet_id=user.cabinet_id)

        cabinet = get_user_cabinet(user)
        if not cabinet:
            return qs.none()
        qs = qs.filter(cabinet=cabinet)

        params = self.request.query_params
        if status_filter := params.get("status"):
            qs = qs.filter(status=status_filter)
        if lawyer := params.get("lawyer") or params.get("assigned_lawyer"):
            qs = qs.filter(assigned_lawyer_id=lawyer)
        if legal_area := params.get("legal_area") or params.get("legalArea"):
            qs = qs.filter(legal_area=legal_area)
        if client := params.get("client"):
            qs = qs.filter(client_id=client)
        if date_from := params.get("date_from") or params.get("dateFrom"):
            qs = qs.filter(created__date__gte=date_from)
        if date_to := params.get("date_to") or params.get("dateTo"):
            qs = qs.filter(created__date__lte=date_to)
        if search := params.get("search"):
            qs = qs.filter(subject__icontains=search) | qs.filter(
                reference__icontains=search
            ) | qs.filter(client__email__icontains=search)
        return qs.distinct()

    def get_serializer_class(self):
        if self.action == "create":
            return ConsultationRequestCreateSerializer
        if self.action == "list":
            return ConsultationRequestListSerializer
        return ConsultationRequestSerializer

    def create(self, request, *args, **kwargs):
        ser = ConsultationRequestCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        cabinet = get_user_cabinet(request.user)
        if not cabinet:
            raise PermissionDenied("No cabinet associated with this account.")

        related_case = None
        related_id = data.get("related_case_id")
        if related_id:
            related_case = get_object_or_404(
                Case, pk=related_id, client=request.user, cabinet=cabinet
            )

        try:
            consultation = create_consultation_request(
                client=request.user,
                cabinet=cabinet,
                subject=data["subject"],
                legal_area=data["legal_area"],
                description=data["description"],
                preferred_format=data["preferred_format"],
                preferred_datetime=data.get("preferred_datetime") or "",
                related_case=related_case,
            )
        except DjangoValidationError as exc:
            _validation_error(exc)

        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    def partial_update(self, request, *args, **kwargs):
        """Staff may update priority (and optionally preferred fields). Status via actions."""
        consultation = self.get_object()
        if not is_cabinet_staff(request.user):
            raise PermissionDenied()
        priority = request.data.get("priority")
        if priority:
            if priority not in ConsultationRequest.Priority.values:
                raise ValidationError({"priority": "Invalid priority."})
            consultation.priority = priority
            consultation.save(update_fields=["priority", "modified"])
        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data
        )

    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        consultation = self.get_object()
        ser = AssignLawyerSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        lawyer = get_object_or_404(User, pk=ser.validated_data["lawyer_id"])
        try:
            consultation = assign_lawyer(consultation, lawyer, actor=request.user)
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data
        )

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        consultation = self.get_object()
        try:
            consultation = confirm_consultation(consultation, actor=request.user)
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data
        )

    @action(detail=True, methods=["post"])
    def schedule(self, request, pk=None):
        """Create or update the consultation case when the appointment is valid.

        Chat confirmation stays on `confirm`. First call creates the case;
        later calls update appointment details when they change (idempotent otherwise).
        """
        consultation = self.get_object()
        ser = ScheduleConsultationSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            consultation, case, created, updated = schedule_consultation(
                consultation,
                actor=request.user,
                payload=ser.validated_data,
            )
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            {
                "created": created,
                "updated": updated,
                "consultation": ConsultationRequestSerializer(
                    consultation, context={"request": request}
                ).data,
                "consultationCase": {
                    "id": case.id,
                    "reference": case.reference,
                    "outcome": (case.case_specific_data or {}).get("outcome") or "SCHEDULED",
                },
            }
        )

    @action(detail=True, methods=["post"])
    def decline(self, request, pk=None):
        consultation = self.get_object()
        ser = DeclineSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            consultation = decline_consultation(
                consultation,
                actor=request.user,
                reason=ser.validated_data.get("reason") or "",
            )
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data
        )

    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        consultation = self.get_object()
        ser = StatusChangeSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            consultation = change_status(
                consultation,
                ser.validated_data["status"],
                actor=request.user,
                reason=ser.validated_data.get("reason") or "",
            )
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            ConsultationRequestSerializer(consultation, context={"request": request}).data
        )

    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        consultation = self.get_object()
        if request.method == "GET":
            qs = consultation.comments.select_related("author").all()
            if is_portal_client(request.user):
                qs = qs.filter(visibility="CLIENT")
            return response.Response(
                ConsultationCommentSerializer(qs, many=True).data
            )
        ser = CommentCreateSerializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        try:
            comment = add_comment(
                consultation,
                author=request.user,
                content=ser.validated_data["content"],
                visibility=ser.validated_data["visibility"],
            )
        except DjangoValidationError as exc:
            _validation_error(exc)
        return response.Response(
            ConsultationCommentSerializer(comment).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=["get", "post"],
        parser_classes=[parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser],
    )
    def attachments(self, request, pk=None):
        consultation = self.get_object()
        if request.method == "GET":
            qs = consultation.attachments.select_related("uploaded_by").all()
            return response.Response(
                ConsultationAttachmentSerializer(
                    qs, many=True, context={"request": request}
                ).data
            )
        upload = request.FILES.get("file")
        if not upload:
            raise ValidationError({"file": "This field is required."})
        try:
            validate_safe_upload_extension(upload)
        except DjangoValidationError as exc:
            _validation_error(exc)
        att = ConsultationAttachment.objects.create(
            consultation=consultation,
            file=upload,
            original_name=getattr(upload, "name", "") or "",
            uploaded_by=request.user,
        )
        ConsultationEvent.objects.create(
            consultation=consultation,
            event_type=ConsultationEvent.EventType.DOCUMENT_UPLOADED,
            actor=request.user,
            metadata={"attachment_id": att.id, "name": att.display_name()},
            client_visible=True,
        )
        log_consultation_request_activity(
            consultation,
            "consultation_document_uploaded",
            f"Document uploaded: {att.display_name()}",
            actor=request.user,
            new_value={"attachment_id": att.id},
        )
        if is_portal_client(request.user):
            from notifications.constants import NotificationPriority, NotificationType
            from notifications.services.notification_service import create_notification
            from notifications.utils.urls import consultation_request_staff_url

            lawyer_id = consultation.assigned_lawyer_id
            if lawyer_id:
                create_notification(
                    recipient_id=lawyer_id,
                    notification_type=NotificationType.CONSULTATION_COMMENT,
                    title=(consultation.subject or "")[:200] or "Consultation",
                    message=f"Le client a ajouté un document : {att.display_name()}.",
                    priority=NotificationPriority.MEDIUM,
                    related_user_id=request.user.id,
                    action_url=consultation_request_staff_url(consultation.id),
                    send_email=False,
                )
        return response.Response(
            ConsultationAttachmentSerializer(att, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"], url_path=r"attachments/(?P<attachment_id>[0-9]+)/download")
    def download_attachment(self, request, pk=None, attachment_id=None):
        consultation = self.get_object()
        att = consultation.attachments.filter(pk=attachment_id).first()
        if not att:
            return response.Response({"detail": "Attachment not found."}, status=404)
        return serve_file_field(request, att.file, filename=att.display_name())


def _portal_attachment_size(att: CaseAttachment) -> int | None:
    try:
        return int(att.file.size) if att.file else None
    except Exception:
        return None


def _portal_attachment_type(att: CaseAttachment) -> str:
    if att.other_type:
        return att.other_type
    name = att.display_name()
    if "." in name:
        return name.rsplit(".", 1)[-1].upper()
    return ""


def _portal_download_url(request, case_id: int, attachment_id: int) -> str | None:
    if not request:
        return None
    path = reverse(
        "portal-case-download-attachment",
        kwargs={"pk": case_id, "attachment_id": attachment_id},
    )
    return absolute_api_url(request, path)


def _serialize_portal_document(att: CaseAttachment, request) -> dict:
    case = att.case
    return {
        "id": att.id,
        "name": att.display_name(),
        "type": _portal_attachment_type(att),
        "size": _portal_attachment_size(att),
        "date": att.created,
        "uploadedBy": (
            att.uploaded_by.get_full_name() or att.uploaded_by.email
            if att.uploaded_by
            else ""
        ),
        "caseId": case.id,
        "caseTitle": case.title,
        "caseReference": case.reference,
        "url": _portal_download_url(request, case.id, att.id) if att.file else None,
    }


CLIENT_TIMELINE_KINDS = frozenset(
    {
        "case_status_updated",
        "client_update_published",
        "consultation_scheduled_from_request",
    }
)


class PortalDashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPortalClient]

    def get(self, request):
        user = request.user
        cabinet = get_user_cabinet(user)
        cases_qs = Case.objects.filter(client=user)
        if cabinet:
            cases_qs = cases_qs.filter(cabinet=cabinet)
        active_cases = cases_qs.exclude(
            status__in=[Case.CaseStatus.CLOSED, Case.CaseStatus.ARCHIVED, Case.CaseStatus.CANCELLED]
        )
        requests_qs = ConsultationRequest.objects.filter(client=user)
        if cabinet:
            requests_qs = requests_qs.filter(cabinet=cabinet)
        pending = requests_qs.exclude(
            status__in=[
                ConsultationRequest.Status.COMPLETED,
                ConsultationRequest.Status.DECLINED,
            ]
        )
        upcoming = requests_qs.filter(
            status__in=[
                ConsultationRequest.Status.CONFIRMED,
                ConsultationRequest.Status.ASSIGNED,
            ]
        ).order_by("-confirmed_at", "-created")[:5]

        from chat.models import ConversationMembership, Message
        from notifications.models import Notification

        memberships = ConversationMembership.objects.filter(
            user=user, is_deleted=False, archived=False
        ).values_list("conversation_id", flat=True)
        unread = (
            Message.objects.filter(conversation_id__in=memberships, is_deleted=False)
            .exclude(sender=user)
            .exclude(read_by=user)
            .count()
        )

        recent_cases = active_cases.order_by("-modified")[:5]
        scheduled = []
        now = timezone.now()
        for row in (
            requests_qs.filter(
                status=ConsultationRequest.Status.CONFIRMED,
                consultation_case__isnull=False,
            )
            .select_related("consultation_case", "assigned_lawyer")
            .order_by("-modified")[:20]
        ):
            data = (row.consultation_case.case_specific_data or {}) if row.consultation_case else {}
            when_raw = data.get("consultationDate")
            when = parse_datetime(when_raw) if isinstance(when_raw, str) else when_raw
            if when is None:
                continue
            if timezone.is_naive(when):
                when = timezone.make_aware(when, timezone.get_current_timezone())
            if when < now:
                continue
            scheduled.append(
                {
                    "consultationId": row.id,
                    "subject": row.subject,
                    "reference": row.reference,
                    "consultationDate": when.isoformat(),
                    "format": data.get("format") or "",
                    "assignedLawyer": (
                        row.assigned_lawyer.get_full_name() or row.assigned_lawyer.email
                        if row.assigned_lawyer
                        else None
                    ),
                }
            )
        scheduled.sort(key=lambda item: item["consultationDate"])
        scheduled = scheduled[:5]

        recent_notifications = list(
            Notification.objects.filter(recipient=user)
            .order_by("-created_at")[:5]
            .values("id", "notification_type", "title", "message", "is_read", "created_at", "action_url")
        )
        for item in recent_notifications:
            item["type"] = item.pop("notification_type")
            item["createdAt"] = item.pop("created_at")
            item["isRead"] = item.pop("is_read")
            item["actionUrl"] = item.pop("action_url") or ""

        return response.Response(
            {
                "clientName": user.get_full_name() or user.email,
                "firmName": cabinet.trade_name if cabinet else None,
                "activeCasesCount": active_cases.count(),
                "pendingConsultationsCount": pending.count(),
                "unreadMessagesCount": unread,
                "upcomingConsultations": ConsultationRequestListSerializer(
                    upcoming, many=True
                ).data,
                "upcomingAppointments": scheduled,
                "recentNotifications": recent_notifications,
                "recentCases": [
                    {
                        "id": c.id,
                        "title": c.title,
                        "reference": c.reference,
                        "status": c.status,
                        "caseType": c.case_type,
                        "updatedAt": c.modified,
                        "assignedLawyer": (
                            (c.assigned_to.get_full_name() or c.assigned_to.email)
                            if c.assigned_to
                            else None
                        ),
                    }
                    for c in recent_cases.select_related("assigned_to")
                ],
                "pendingConsultations": ConsultationRequestListSerializer(
                    pending.order_by("-created")[:5], many=True
                ).data,
            }
        )


class PortalDocumentsView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPortalClient]

    def get(self, request):
        user = request.user
        cabinet = get_user_cabinet(user)
        qs = (
            CaseAttachment.objects.filter(case__client=user, client_visible=True)
            .select_related("case", "uploaded_by")
            .order_by("-created")
        )
        if cabinet:
            qs = qs.filter(case__cabinet=cabinet)
        return response.Response(
            [_serialize_portal_document(att, request) for att in qs[:200]]
        )


class PortalCaseViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [permissions.IsAuthenticated, IsPortalClient]

    def get_queryset(self):
        user = self.request.user
        qs = Case.objects.filter(client=user).select_related(
            "assigned_to", "cabinet", "client"
        )
        cabinet = get_user_cabinet(user)
        if cabinet:
            qs = qs.filter(cabinet=cabinet)
        return qs

    def list(self, request, *args, **kwargs):
        data = []
        for c in self.get_queryset().order_by("-modified"):
            data.append(self._serialize_case(c, detail=False))
        return response.Response(data)

    def retrieve(self, request, *args, **kwargs):
        case = self.get_object()
        return response.Response(self._serialize_case(case, detail=True))

    @action(
        detail=True,
        methods=["get"],
        url_path=r"attachments/(?P<attachment_id>[0-9]+)/download",
        url_name="download-attachment",
    )
    def download_attachment(self, request, pk=None, attachment_id=None):
        case = self.get_object()
        att = CaseAttachment.objects.filter(
            pk=attachment_id, case=case, client_visible=True
        ).first()
        if not att or not att.file:
            return response.Response({"detail": "Attachment not found."}, status=404)
        return serve_file_field(request, att.file, filename=att.display_name())

    def _serialize_case(self, case: Case, *, detail: bool):
        from dashboard.models import ActivityLog

        payload = {
            "id": case.id,
            "title": case.title,
            "reference": case.reference,
            "caseType": case.case_type,
            "status": case.status,
            "category": case.category,
            "summary": (case.summary or "").strip() or None,
            "openedAt": case.created,
            "updatedAt": case.modified,
            "lawFirm": case.cabinet.trade_name if case.cabinet else None,
            "assignedLawyer": (
                {
                    "id": case.assigned_to.id,
                    "fullName": case.assigned_to.get_full_name() or case.assigned_to.email,
                    "email": case.assigned_to.email,
                }
                if case.assigned_to
                else None
            ),
        }
        if not detail:
            return payload

        # Curated client view: do not expose the full internal description.
        payload["description"] = None

        attachments = (
            CaseAttachment.objects.filter(case=case, client_visible=True)
            .select_related("uploaded_by", "case")
            .order_by("-created")
        )
        request = self.request
        docs = [_serialize_portal_document(att, request) for att in attachments]

        timeline = [
            {
                "id": f"created-{case.id}",
                "kind": "case_created",
                "message": "Case opened",
                "created": case.created,
            }
        ]
        if case.cabinet_id:
            logs = (
                ActivityLog.objects.filter(
                    cabinet_id=case.cabinet_id,
                    entity_id=str(case.id),
                    entity_type__in=["case", "consultation", "case_client_update"],
                )
                .order_by("created")[:50]
            )
            for row in logs:
                if row.entity_type == "case_client_update" or row.kind in CLIENT_TIMELINE_KINDS:
                    timeline.append(
                        {
                            "id": row.id,
                            "kind": row.kind,
                            "message": row.message,
                            "created": row.created,
                        }
                    )

        from cases.models import CaseClientUpdate

        updates = CaseClientUpdate.objects.filter(case=case).order_by("-created")[:20]
        payload["documents"] = docs
        payload["timeline"] = timeline
        payload["updates"] = [
            {
                "id": u.id,
                "content": u.content,
                "authorName": (
                    u.author.get_full_name() or u.author.email if u.author else ""
                ),
                "created": u.created,
            }
            for u in updates.select_related("author")
        ]
        payload["requiredActions"] = []
        return payload
