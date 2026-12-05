from datetime import datetime, time

from django.db.models import F, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from cases.models import Case, CaseSession
from cases.validators import _parse_datetime
from core.downloads import serve_file_field
from core.utils import get_user_cabinet
from tasks.models import Appointment, Task

from ..models import User
from .helpers import _user_shares_cabinet


USER_MEDIA_FIELDS = {
    "image": "image",
    "national-id": "national_id",
    "bar-attestation": "bar_attestation",
    "professional-card": "professional_card",
}


def _can_download_user_media(request_user: User, target: User, field: str) -> bool:
    if request_user.id == target.id or request_user.is_staff:
        return True
    if not _user_shares_cabinet(request_user, target):
        return False
    # Profile photos are visible to the whole cabinet. Identity documents stay restricted.
    if field == "image":
        return True
    return (
        getattr(request_user, "role", None) in (User.Role.OWNER, User.Role.ADMIN)
        or request_user.is_cabinet_owner()
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def user_media_download(request, pk, field):
    target = get_object_or_404(User, pk=pk)
    model_field = USER_MEDIA_FIELDS.get(field)
    if model_field is None or not _can_download_user_media(request.user, target, model_field):
        return Response({"detail": "Not found."}, status=404)
    file_field = getattr(target, model_field, None)
    return serve_file_field(request, file_field)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def user_workspace(request, pk):
    """Tasks and availability summary for the direct-chat contact panel."""
    target = get_object_or_404(User, pk=pk)
    if not _user_shares_cabinet(request.user, target):
        return Response({"detail": "Not found."}, status=404)

    cab = get_user_cabinet(request.user)
    if not cab:
        return Response({"detail": "Not found."}, status=404)

    now = timezone.now()

    tasks_qs = (
        Task.objects.filter(assigned_to=target, cabinet=cab)
        .exclude(status=Task.TaskStatus.DONE)
        .select_related("case")
        .order_by(F("due_date").asc(nulls_last=True), "id")[:10]
    )

    tasks_out = []
    for t in tasks_qs:
        rc = None
        if t.case_id:
            k = t.case
            rc = {"id": str(k.id), "reference": k.reference, "title": k.title}
        due = t.due_date.isoformat() if t.due_date else None
        est = float(t.estimated_hours) if t.estimated_hours is not None else None
        tasks_out.append(
            {
                "id": str(t.id),
                "title": t.title,
                "status": t.status,
                "priority": str(t.priority).upper() if t.priority else None,
                "dueDate": due,
                "relatedCase": rc,
                "estimatedHours": est,
            }
        )

    assigned_cases_qs = Case.objects.filter(assigned_to=target, cabinet=cab)
    total_assigned = assigned_cases_qs.count()
    in_progress = assigned_cases_qs.filter(status=Case.CaseStatus.IN_PROGRESS).count()
    # Cap loops that walk case_specific_data / upcoming events.
    assigned_cases = list(assigned_cases_qs[:50])

    urgent = 0
    for c in assigned_cases:
        data = c.case_specific_data or {}
        if c.case_type in (Case.CaseType.LITIGATION, Case.CaseType.ADMINISTRATIVE):
            if str(data.get("priority") or "").upper() == "URGENT":
                urgent += 1
        elif c.case_type == Case.CaseType.CONSULTATION:
            if str(data.get("consultationType") or "").upper() == "URGENT":
                urgent += 1

    if total_assigned <= 3:
        workload = "LOW"
    elif total_assigned <= 6:
        workload = "MEDIUM"
    else:
        workload = "HIGH"

    events: list[tuple] = []

    for t in Task.objects.filter(assigned_to=target, cabinet=cab).exclude(
        status=Task.TaskStatus.DONE
    )[:50]:
        if not t.due_date:
            continue
        dt = timezone.make_aware(
            datetime.combine(t.due_date, time.min), timezone.get_current_timezone()
        )
        if dt < now:
            continue
        ref = t.case.reference if t.case_id else None
        events.append((dt, "TASK_DUE", t.title, "Task Due", ref))

    for a in Appointment.objects.filter(cabinet=cab).filter(
        Q(attendees=target) | Q(created_by=target)
    )[:50]:
        if not a.start_at or a.start_at < now:
            continue
        ref = a.case.reference if a.case_id else None
        events.append((a.start_at, "APPOINTMENT", a.title, "Appointment", ref))

    for c in assigned_cases:
        data = c.case_specific_data or {}
        ref = c.reference
        if c.case_type == Case.CaseType.CONSULTATION:
            dt = _parse_datetime(data.get("consultationDate"))
            if dt:
                if timezone.is_naive(dt):
                    dt = timezone.make_aware(dt, timezone.get_current_timezone())
                if dt >= now:
                    events.append((dt, "CONSULTATION", c.title, "Consultation", ref))
        elif c.case_type == Case.CaseType.ADMINISTRATIVE:
            dt = _parse_datetime(data.get("dueDate"))
            if dt:
                if timezone.is_naive(dt):
                    dt = timezone.make_aware(dt, timezone.get_current_timezone())
                if dt >= now:
                    events.append((dt, "DEADLINE", c.title, "Due Date", ref))
        elif c.case_type == Case.CaseType.LITIGATION:
            field_labels = [
                ("nextHearingDate", "HEARING", "Next Hearing"),
                ("firstHearingDate", "HEARING", "First Hearing"),
                ("statuteOfLimitationsDate", "DEADLINE", "Statute of Limitations"),
            ]
            for field, etype, lbl in field_labels:
                dt = _parse_datetime(data.get(field))
                if not dt:
                    continue
                if timezone.is_naive(dt):
                    dt = timezone.make_aware(dt, timezone.get_current_timezone())
                if dt < now:
                    continue
                events.append((dt, etype, c.title, lbl, ref))
            kds = data.get("keyDeadlines")
            if isinstance(kds, list):
                for kd in kds:
                    if not isinstance(kd, dict):
                        continue
                    kl = kd.get("label")
                    if not kl or not str(kl).strip():
                        continue
                    dt = _parse_datetime(kd.get("date"))
                    if not dt:
                        continue
                    if timezone.is_naive(dt):
                        dt = timezone.make_aware(dt, timezone.get_current_timezone())
                    if dt < now:
                        continue
                    events.append((dt, "DEADLINE", c.title, str(kl).strip(), ref))

    for sess in CaseSession.objects.filter(
        case__assigned_to=target, case__cabinet=cab
    )[:50]:
        if sess.type != CaseSession.CaseSessionType.HEARING:
            continue
        dt = sess.date
        if not dt:
            continue
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt, timezone.get_current_timezone())
        if dt < now:
            continue
        events.append((dt, "HEARING", sess.case.title, "Next Hearing", sess.case.reference))

    events.sort(key=lambda x: x[0])
    upcoming = [
        {
            "type": typ,
            "title": title,
            "date": dt.isoformat(),
            "label": label,
            "caseReference": cref,
        }
        for dt, typ, title, label, cref in events[:5]
    ]

    return Response(
        {
            "tasks": tasks_out,
            "availability": {
                "totalAssigned": total_assigned,
                "inProgress": in_progress,
                "urgent": urgent,
                "upcomingEvents": upcoming,
                "workloadLevel": workload,
            },
        }
    )
