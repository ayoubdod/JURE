"""Schedule a confirmed consultation request into one Case.

Confirmation opens chat and leaves the request active. A Case is created only
when this step receives a valid appointment. Repeating with the same details is
idempotent; a changed payload updates the existing case and notifies the client.
"""
from __future__ import annotations

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.formats import date_format
from django.utils.translation import gettext as _

from cases.activity import log_consultation_activity
from cases.models import Case
from cases.reference import allocate_typed_reference
from cases.validators import validate_consultation_data
from consultations.activity import log_consultation_request_activity
from consultations.models import ConsultationEvent, ConsultationRequest
from consultations.services.workflow import _lock_consultation, _notify_client, _subject_title
from notifications.constants import NotificationType

# Request legal areas that already match a consultation case domain.
# Every other area is kept on the request and, when the lawyer picks OTHER
# without a custom label, copied into customLegalDomain.
DIRECT_LEGAL_DOMAINS = {"CORPORATE", "LABOR", "REAL_ESTATE"}

_APPOINTMENT_COMPARE_KEYS = (
    "consultationDate",
    "format",
    "durationMinutes",
    "consultationType",
    "legalDomain",
    "customLegalDomain",
    "address",
    "city",
    "phoneNumber",
    "videoLink",
)


def build_case_specific_data(consultation: ConsultationRequest, payload: dict) -> dict:
    """Map a schedule payload onto validated consultation case data.

    The client's original legal area, preferred format, and free-text time stay
    on the request. The case stores the lawyer's appointment.
    """
    when = payload["consultationDate"]
    if timezone.is_naive(when):
        when = timezone.make_aware(when, timezone.get_current_timezone())

    legal_domain = payload["legalDomain"]
    custom = (payload.get("customLegalDomain") or "").strip()
    if legal_domain == "OTHER" and not custom and consultation.legal_area not in DIRECT_LEGAL_DOMAINS | {"OTHER"}:
        custom = consultation.legal_area

    data = {
        "consultationType": payload["consultationType"],
        "legalDomain": legal_domain,
        "consultationDate": when.isoformat(),
        "format": payload["format"],
        "legalQuestion": consultation.description,
        "durationMinutes": payload.get("durationMinutes") or 60,
        "outcome": "SCHEDULED",
    }
    if custom:
        data["customLegalDomain"] = custom
    for key in ("address", "city", "phoneNumber", "videoLink"):
        value = payload.get(key)
        if isinstance(value, str):
            value = value.strip()
        if value:
            data[key] = value
    return validate_consultation_data(data)


def _assert_same_cabinet_client(consultation: ConsultationRequest) -> None:
    client = consultation.client
    if client is None or client.cabinet_id != consultation.cabinet_id or client.is_cabinet_member:
        raise ValidationError(_("The consultation client must already belong to this cabinet."))


def _assert_same_cabinet_lawyer(consultation: ConsultationRequest) -> None:
    lawyer = consultation.assigned_lawyer
    if lawyer is None:
        raise ValidationError(_("Assign a lawyer before scheduling the consultation."))
    lawyer_cabinet = getattr(lawyer, "cabinet_id", None)
    owner_id = getattr(consultation.cabinet, "owner_id", None)
    if lawyer_cabinet != consultation.cabinet_id and owner_id != lawyer.id:
        raise ValidationError(_("Lawyer must belong to the same cabinet."))
    if not getattr(lawyer, "is_cabinet_member", False) and owner_id != lawyer.id:
        raise ValidationError(_("Assigned lawyer must be a cabinet team member."))


def _norm_when(raw) -> str:
    when = parse_datetime(raw) if isinstance(raw, str) else raw
    if when is None:
        return str(raw or "").strip()
    if timezone.is_naive(when):
        when = timezone.make_aware(when, timezone.get_current_timezone())
    return timezone.localtime(when).isoformat()


def _appointment_fingerprint(data: dict) -> tuple:
    """Stable compare key for appointment fields only."""
    parts = []
    for key in _APPOINTMENT_COMPARE_KEYS:
        value = data.get(key)
        if key == "consultationDate":
            parts.append(_norm_when(value))
        elif key == "durationMinutes":
            parts.append(int(value or 60))
        elif isinstance(value, str):
            parts.append(value.strip())
        else:
            parts.append(value or "")
    return tuple(parts)


@transaction.atomic
def schedule_consultation(
    consultation: ConsultationRequest,
    *,
    actor,
    payload: dict,
) -> tuple[ConsultationRequest, Case, bool, bool]:
    """Create or update the consultation case for this request.

    Returns (request, case, created, updated).
    `created` is True on first schedule. `updated` is True when an existing
    appointment's details change. Unchanged re-posts return both False.
    """
    consultation = _lock_consultation(consultation)
    if consultation.consultation_case_id:
        return _update_existing_schedule(consultation, actor=actor, payload=payload)

    if consultation.status != ConsultationRequest.Status.CONFIRMED:
        raise ValidationError(
            _("Confirm the request before scheduling a consultation.")
        )

    _assert_same_cabinet_client(consultation)
    _assert_same_cabinet_lawyer(consultation)
    if consultation.cabinet_id is None:
        raise ValidationError(_("Consultation request has no cabinet."))

    case_data = build_case_specific_data(consultation, payload)
    reference = allocate_typed_reference(consultation.cabinet, Case.CaseType.CONSULTATION)
    case = Case.objects.create(
        title=consultation.subject,
        description=consultation.description,
        reference=reference,
        court="",
        cabinet=consultation.cabinet,
        client=consultation.client,
        assigned_to=consultation.assigned_lawyer,
        case_type=Case.CaseType.CONSULTATION,
        case_specific_data=case_data,
        created_by=actor if getattr(actor, "is_authenticated", False) else None,
        updated_by=actor if getattr(actor, "is_authenticated", False) else None,
    )
    consultation.consultation_case = case
    consultation.save(update_fields=["consultation_case", "modified"])

    _add_scheduled_event(consultation, case, actor, case_data, updated=False)
    _notify_client_of_schedule(consultation, case_data, updated=False)
    log_consultation_request_activity(
        consultation,
        "consultation_scheduled",
        f"Consultation {consultation.reference} scheduled as {case.reference}",
        actor=actor,
        new_value={
            "consultation_case_id": case.id,
            "case_reference": case.reference,
            "consultationDate": case_data.get("consultationDate"),
        },
    )
    log_consultation_activity(
        case,
        "consultation_scheduled_from_request",
        f"Scheduled from request {consultation.reference}",
        actor=actor,
        new_value={
            "consultation_request_id": consultation.id,
            "request_reference": consultation.reference,
        },
    )
    return consultation, case, True, False


def _update_existing_schedule(
    consultation: ConsultationRequest,
    *,
    actor,
    payload: dict,
) -> tuple[ConsultationRequest, Case, bool, bool]:
    case = consultation.consultation_case
    case = Case.objects.select_for_update().get(pk=case.pk)
    case_data = build_case_specific_data(consultation, payload)
    existing = case.case_specific_data or {}
    if _appointment_fingerprint(existing) == _appointment_fingerprint(case_data):
        return consultation, case, False, False

    # Replace appointment fields; keep other case data (notes, close summary, etc.).
    merged = dict(existing)
    for key in _APPOINTMENT_COMPARE_KEYS:
        if key in case_data:
            merged[key] = case_data[key]
        else:
            merged.pop(key, None)
    if case_data.get("legalQuestion"):
        merged["legalQuestion"] = case_data["legalQuestion"]
    merged["outcome"] = existing.get("outcome") or case_data.get("outcome") or "SCHEDULED"
    case.case_specific_data = validate_consultation_data(merged)
    if getattr(actor, "is_authenticated", False):
        case.updated_by = actor
        case.save(update_fields=["case_specific_data", "updated_by", "modified"])
    else:
        case.save(update_fields=["case_specific_data", "modified"])

    _add_scheduled_event(consultation, case, actor, case.case_specific_data, updated=True)
    _notify_client_of_schedule(consultation, case.case_specific_data, updated=True)
    log_consultation_request_activity(
        consultation,
        "consultation_appointment_updated",
        f"Appointment for {consultation.reference} updated on {case.reference}",
        actor=actor,
        new_value={
            "consultation_case_id": case.id,
            "case_reference": case.reference,
            "consultationDate": case.case_specific_data.get("consultationDate"),
        },
    )
    log_consultation_activity(
        case,
        "consultation_appointment_updated",
        f"Appointment updated from request {consultation.reference}",
        actor=actor,
        new_value={
            "consultation_request_id": consultation.id,
            "request_reference": consultation.reference,
            "consultationDate": case.case_specific_data.get("consultationDate"),
        },
    )
    return consultation, case, False, True


def _appointment_when_label(raw) -> str:
    when = parse_datetime(raw) if isinstance(raw, str) else raw
    if when is None:
        return str(raw or "").strip()
    if timezone.is_naive(when):
        when = timezone.make_aware(when, timezone.get_current_timezone())
    return date_format(timezone.localtime(when), "SHORT_DATETIME_FORMAT")


def _notify_client_of_schedule(
    consultation: ConsultationRequest,
    case_data: dict,
    *,
    updated: bool,
) -> None:
    """Email and in-app notice with the appointment the lawyer planned or changed."""
    format_labels = {
        "VIDEO": _("Video consultation"),
        "PHONE": _("Phone"),
        "IN_PERSON": _("In person"),
        "CHAT": _("JURE Chat"),
    }
    fmt = str(case_data.get("format") or "").strip()
    if updated:
        lines = [
            _("Your consultation %(ref)s appointment has been updated.")
            % {"ref": consultation.reference},
        ]
        title = _subject_title(consultation, _("Consultation appointment updated"))
        ntype = NotificationType.CONSULTATION_APPOINTMENT_UPDATED
    else:
        lines = [
            _("Your consultation %(ref)s has been scheduled.")
            % {"ref": consultation.reference},
        ]
        title = _subject_title(consultation, _("Consultation scheduled"))
        ntype = NotificationType.CONSULTATION_SCHEDULED

    lines.extend(
        [
            _("When: %(when)s")
            % {"when": _appointment_when_label(case_data.get("consultationDate"))},
            _("Format: %(format)s") % {"format": format_labels.get(fmt, fmt or "—")},
        ]
    )
    duration = case_data.get("durationMinutes")
    if duration:
        lines.append(_("Duration: %(minutes)s min") % {"minutes": duration})
    video = (case_data.get("videoLink") or "").strip()
    phone = (case_data.get("phoneNumber") or "").strip()
    address = (case_data.get("address") or "").strip()
    city = (case_data.get("city") or "").strip()
    if video:
        lines.append(_("Video link: %(link)s") % {"link": video})
    if phone:
        lines.append(_("Phone: %(phone)s") % {"phone": phone})
    place = ", ".join(part for part in (address, city) if part)
    if place:
        lines.append(_("Place: %(place)s") % {"place": place})

    _notify_client(
        consultation,
        ntype,
        title,
        "\n".join(lines),
    )


def _add_scheduled_event(consultation, case, actor, case_data: dict, *, updated: bool) -> None:
    ConsultationEvent.objects.create(
        consultation=consultation,
        event_type=ConsultationEvent.EventType.SCHEDULED,
        actor=actor,
        metadata={
            "case_id": case.id,
            "case_reference": case.reference,
            "consultationDate": case_data.get("consultationDate"),
            "format": case_data.get("format"),
            "consultationType": case_data.get("consultationType"),
            "legalDomain": case_data.get("legalDomain"),
            "updated": updated,
        },
        client_visible=True,
    )
