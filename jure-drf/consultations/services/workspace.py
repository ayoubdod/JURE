"""Read-only cabinet feed of portal requests and consultation cases.

A request that already has a consultation case is not returned on its own.
The case row carries the original request reference.
"""
from __future__ import annotations

from django.db.models import Q

from cases.models import Case
from consultations.models import ConsultationRequest

STAGE_RECEIVED = "received"
STAGE_TO_PROCESS = "to_process"
STAGE_TO_CONFIRM = "to_confirm"
STAGE_SCHEDULED = "scheduled"
STAGE_COMPLETED = "completed"
STAGE_CANCELLED = "cancelled"

WORKSPACE_STAGES = (
    STAGE_RECEIVED,
    STAGE_TO_PROCESS,
    STAGE_TO_CONFIRM,
    STAGE_SCHEDULED,
    STAGE_COMPLETED,
    STAGE_CANCELLED,
)

REQUEST_STAGES = {
    ConsultationRequest.Status.SUBMITTED: STAGE_RECEIVED,
    ConsultationRequest.Status.UNDER_REVIEW: STAGE_RECEIVED,
    ConsultationRequest.Status.NEEDS_INFORMATION: STAGE_TO_PROCESS,
    ConsultationRequest.Status.ASSIGNED: STAGE_TO_CONFIRM,
    ConsultationRequest.Status.CONFIRMED: STAGE_TO_CONFIRM,
    ConsultationRequest.Status.IN_PROGRESS: STAGE_TO_CONFIRM,
    ConsultationRequest.Status.COMPLETED: STAGE_COMPLETED,
    ConsultationRequest.Status.DECLINED: STAGE_CANCELLED,
}

COMPLETED_OUTCOMES = {"COMPLETED", "NO_SHOW", "CONVERTED_TO_CASE"}


def request_stage(status: str) -> str:
    return REQUEST_STAGES.get(status, STAGE_RECEIVED)


def consultation_stage(outcome: str, case_status: str) -> str:
    if outcome == "CANCELLED" or case_status == Case.CaseStatus.CANCELLED:
        return STAGE_CANCELLED
    if outcome in COMPLETED_OUTCOMES:
        return STAGE_COMPLETED
    return STAGE_SCHEDULED


def _person_name(user) -> str:
    if not user:
        return ""
    return user.get_full_name() or user.email or ""


def _request_item(row: ConsultationRequest) -> dict:
    return {
        "key": f"request:{row.id}",
        "kind": "request",
        "origin": "portal",
        "stage": request_stage(row.status),
        "requestId": row.id,
        "requestReference": row.reference,
        "requestStatus": row.status,
        "caseId": None,
        "caseReference": None,
        "caseStatus": None,
        "reference": row.reference,
        "title": row.subject,
        "status": row.status,
        "clientId": row.client_id,
        "clientName": _person_name(row.client),
        "lawyerId": row.assigned_lawyer_id,
        "lawyerName": _person_name(row.assigned_lawyer),
        "legalArea": row.legal_area,
        "legalDomain": None,
        "format": row.preferred_format,
        "scheduledAt": None,
        "priority": row.priority,
        "createdAt": row.created,
    }


def _case_item(case: Case, source: ConsultationRequest | None) -> dict:
    data = case.case_specific_data or {}
    outcome = str(data.get("outcome") or "")
    origin = "portal" if source is not None else "cabinet"
    return {
        "key": f"case:{case.id}",
        "kind": "consultation",
        "origin": origin,
        "stage": consultation_stage(outcome, case.status),
        "requestId": source.id if source else None,
        "requestReference": source.reference if source else None,
        "requestStatus": source.status if source else None,
        "caseId": case.id,
        "caseReference": case.reference,
        "caseStatus": case.status,
        "reference": case.reference,
        "title": case.title,
        "status": outcome or case.status,
        "clientId": case.client_id,
        "clientName": _person_name(case.client),
        "lawyerId": case.assigned_to_id,
        "lawyerName": _person_name(case.assigned_to),
        "legalArea": source.legal_area if source else None,
        "legalDomain": data.get("legalDomain") or None,
        "format": data.get("format") or None,
        "scheduledAt": data.get("consultationDate") or None,
        "priority": source.priority if source else None,
        "createdAt": case.created,
    }


def _search_requests(qs, term: str):
    return qs.filter(
        Q(subject__icontains=term)
        | Q(reference__icontains=term)
        | Q(description__icontains=term)
        | Q(client__first_name__icontains=term)
        | Q(client__last_name__icontains=term)
        | Q(client__email__icontains=term)
        | Q(assigned_lawyer__first_name__icontains=term)
        | Q(assigned_lawyer__last_name__icontains=term)
    )


def _search_cases(qs, term: str):
    return qs.filter(
        Q(title__icontains=term)
        | Q(reference__icontains=term)
        | Q(description__icontains=term)
        | Q(client__first_name__icontains=term)
        | Q(client__last_name__icontains=term)
        | Q(client__email__icontains=term)
        | Q(assigned_to__first_name__icontains=term)
        | Q(assigned_to__last_name__icontains=term)
        | Q(source_consultation_request__reference__icontains=term)
        | Q(source_consultation_request__subject__icontains=term)
    )


def workspace_feed(cabinet, *, search: str = "") -> list[dict]:
    """Cabinet-scoped rows. Requests that already have a case are omitted."""
    if cabinet is None:
        return []

    requests = ConsultationRequest.objects.filter(
        cabinet=cabinet,
        consultation_case__isnull=True,
    ).select_related("client", "assigned_lawyer")
    cases = Case.objects.filter(
        cabinet=cabinet,
        case_type=Case.CaseType.CONSULTATION,
        parent_consultation__isnull=True,
    ).select_related("client", "assigned_to", "source_consultation_request")

    term = (search or "").strip()
    if term:
        requests = _search_requests(requests, term)
        cases = _search_cases(cases, term)

    items = [_request_item(row) for row in requests]
    for case in cases:
        try:
            source = case.source_consultation_request
        except ConsultationRequest.DoesNotExist:
            source = None
        items.append(_case_item(case, source))
    items.sort(key=lambda row: row["createdAt"], reverse=True)
    return items


def stage_counts(items: list[dict]) -> dict[str, int]:
    counts = {stage: 0 for stage in WORKSPACE_STAGES}
    for item in items:
        stage = item.get("stage")
        if stage in counts:
            counts[stage] += 1
    return counts
