"""Snapshot ingest, change detection, and lawyer-validated case updates."""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import date, datetime

from django.db import IntegrityError, transaction
from django.utils import timezone

from cases.models import Case
from cases.validators import _parse_datetime
from notifications.constants import NotificationPriority, NotificationType
from notifications.services.notification_service import create_notification
from notifications.utils.urls import case_action_url

from .connectors import ConnectorResult, get_connector
from .models import (
    CourtFieldProposal,
    CourtNotice,
    CourtProcedure,
    CourtSnapshot,
    CourtSyncLog,
    CourtTracking,
)

logger = logging.getLogger(__name__)

EVENT_TYPES = {choice for choice, _label in CourtProcedure.EventType.choices}
HEARING_EVENT_TYPES = {"HEARING", "POSTPONEMENT"}
PROTECTED_JSON_KEYS = ("legalArguments", "clientRole", "opposingParty")
SOURCE_MANUAL = CourtSnapshot.SourceKind.MANUAL_VERIFICATION
MAX_PROCEDURES = 50
MAX_DESCRIPTION = 2000

MANUAL_REQUIRED_MESSAGE = (
    "Mahakim cannot be retrieved automatically. Open the case on Mahakim and "
    "record what you verified. This result does not mean the court file is unchanged."
)
NOT_CONFIGURED_MESSAGE = (
    "Tracking is not configured. This does not mean the court file is unchanged."
)


class CourtTrackingError(Exception):
    def __init__(self, code: str, message: str, *, status_code: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass
class SyncOutcome:
    result: str
    message: str
    error_category: str
    changes_detected: int
    records_retrieved: int
    snapshot_id: int | None
    log_id: int | None
    confirms_no_developments: bool = False


def _now():
    return timezone.now()


def _clip(value: str, limit: int = 500) -> str:
    text = " ".join((value or "").split())
    return text[:limit]


def _date_str(value) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    parsed = _parse_datetime(value)
    if parsed is None:
        return ""
    return parsed.date().isoformat()


def _as_date(value) -> date | None:
    iso = _date_str(value)
    if not iso:
        return None
    return date.fromisoformat(iso)


def content_hash(normalized: dict) -> str:
    raw = json.dumps(normalized, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def event_fingerprint(event: dict) -> str:
    payload = {
        "external_event_id": (event.get("external_event_id") or "").strip(),
        "event_type": event.get("event_type") or "",
        "description": " ".join((event.get("description") or "").split()),
        "event_date": _date_str(event.get("event_date")),
        "hearing_date": _date_str(event.get("hearing_date")),
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _require_text(payload: dict, key: str, *, limit: int) -> str:
    value = payload.get(key)
    if value is None:
        return ""
    if not isinstance(value, str):
        raise CourtTrackingError("VALIDATION", f"{key} must be text.")
    return _clip(value, limit)


def normalize_manual_entry(tracking: CourtTracking, payload: dict) -> dict:
    """Build a normalized dossier from a lawyer-verified form. No inference."""
    if not isinstance(payload, dict):
        raise CourtTrackingError("VALIDATION", "Manual entry must be an object.")

    procedures_in = payload.get("procedures") or []
    if not isinstance(procedures_in, list):
        raise CourtTrackingError("VALIDATION", "procedures must be a list.")
    if len(procedures_in) > MAX_PROCEDURES:
        raise CourtTrackingError("VALIDATION", "Too many procedural events in one entry.")

    procedures = []
    for index, raw in enumerate(procedures_in):
        if not isinstance(raw, dict):
            raise CourtTrackingError("VALIDATION", f"procedures[{index}] must be an object.")
        event_type = (raw.get("event_type") or "").strip()
        if event_type not in EVENT_TYPES:
            raise CourtTrackingError(
                "VALIDATION",
                f"procedures[{index}].event_type is not a known procedural type.",
            )
        description = _require_text(raw, "description", limit=MAX_DESCRIPTION)
        if not description:
            raise CourtTrackingError("VALIDATION", f"procedures[{index}].description is required.")
        event_date = _date_str(raw.get("event_date")) or None
        hearing_date = _date_str(raw.get("hearing_date")) or None
        if raw.get("event_date") and not event_date:
            raise CourtTrackingError("VALIDATION", f"procedures[{index}].event_date is invalid.")
        if raw.get("hearing_date") and not hearing_date:
            raise CourtTrackingError("VALIDATION", f"procedures[{index}].hearing_date is invalid.")
        external_event_id = _require_text(raw, "external_event_id", limit=120)
        event = {
            "event_type": event_type,
            "description": description,
            "event_date": event_date,
            "hearing_date": hearing_date,
            "external_event_id": external_event_id,
        }
        event["fingerprint"] = event_fingerprint(event)
        procedures.append(event)

    next_hearing = payload.get("next_hearing_date")
    filing = payload.get("filing_date")
    next_hearing_iso = _date_str(next_hearing) or None
    filing_iso = _date_str(filing) or None
    if next_hearing and not next_hearing_iso:
        raise CourtTrackingError("VALIDATION", "next_hearing_date is invalid.")
    if filing and not filing_iso:
        raise CourtTrackingError("VALIDATION", "filing_date is invalid.")

    return {
        "provider": tracking.provider,
        "source_kind": SOURCE_MANUAL,
        "external_case_number": _require_text(payload, "external_case_number", limit=120)
        or tracking.external_case_number,
        "court_name": _require_text(payload, "court_name", limit=255),
        "court_reference": _require_text(payload, "court_reference", limit=120),
        "jurisdiction": _require_text(payload, "jurisdiction", limit=64),
        "city": _require_text(payload, "city", limit=120),
        "judge_name": _require_text(payload, "judge_name", limit=255),
        "filing_date": filing_iso,
        "next_hearing_date": next_hearing_iso,
        "procedures": procedures,
    }


def compare_procedures(previous: dict | None, current: dict) -> dict:
    previous_events = list((previous or {}).get("procedures") or [])
    current_events = list(current.get("procedures") or [])
    prev_by_fp = {event["fingerprint"]: event for event in previous_events}
    prev_by_ext = {
        event["external_event_id"]: event
        for event in previous_events
        if event.get("external_event_id")
    }
    current_fps = {event["fingerprint"] for event in current_events}
    new, modified, unchanged = [], [], []
    for event in current_events:
        fingerprint = event["fingerprint"]
        if fingerprint in prev_by_fp:
            unchanged.append(fingerprint)
            continue
        external_id = event.get("external_event_id") or ""
        prior = prev_by_ext.get(external_id) if external_id else None
        if prior and prior["fingerprint"] != fingerprint:
            modified.append(
                {
                    "previous": prior["fingerprint"],
                    "current": fingerprint,
                    "external_event_id": external_id,
                }
            )
        else:
            new.append(fingerprint)
    absent = [fingerprint for fingerprint in prev_by_fp if fingerprint not in current_fps]
    return {
        "new": new,
        "modified": modified,
        "unchanged": unchanged,
        "absent": absent,
    }


def _hearing_candidate(normalized: dict) -> str:
    explicit = _date_str(normalized.get("next_hearing_date"))
    if explicit:
        return explicit
    dates = []
    for event in normalized.get("procedures") or []:
        if event.get("event_type") not in HEARING_EVENT_TYPES:
            continue
        iso = _date_str(event.get("hearing_date") or event.get("event_date"))
        if iso:
            dates.append(iso)
    return max(dates) if dates else ""


def _date_order_conflict(case_data: dict, proposed_next: str) -> bool:
    filing = _parse_datetime(case_data.get("filingDate"))
    first = _parse_datetime(case_data.get("firstHearingDate"))
    nxt = _parse_datetime(proposed_next)
    if filing and nxt and filing > nxt:
        return True
    if first and nxt and first > nxt:
        return True
    return False


def _open_proposal(tracking, field_key: str, proposed_value: str):
    return CourtFieldProposal.objects.filter(
        tracking=tracking,
        field_key=field_key,
        proposed_value=proposed_value,
        status__in=[CourtFieldProposal.Status.PENDING, CourtFieldProposal.Status.CONFLICT],
    ).exists()


def _add_proposal(*, tracking, snapshot, field_key, current_value, proposed_value, policy, reason, status, procedure=None):
    if not proposed_value or proposed_value == current_value:
        return None
    if _open_proposal(tracking, field_key, proposed_value):
        return None
    return CourtFieldProposal.objects.create(
        tracking=tracking,
        snapshot=snapshot,
        procedure=procedure,
        field_key=field_key,
        current_value=current_value[:255],
        proposed_value=proposed_value[:255],
        status=status,
        apply_policy=policy,
        reason=reason,
    )


def _case_text(case_data: dict, *keys: str) -> str:
    for key in keys:
        value = case_data.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def build_proposals(tracking: CourtTracking, snapshot: CourtSnapshot, normalized: dict) -> list[CourtFieldProposal]:
    case = tracking.case
    data = dict(case.case_specific_data or {})
    created = []

    hearing = _hearing_candidate(normalized)
    current_hearing = _date_str(data.get("nextHearingDate"))
    if hearing and hearing != current_hearing:
        conflict = _date_order_conflict(data, hearing)
        linked = None
        if hearing:
            linked = (
                CourtProcedure.objects.filter(
                    tracking=tracking,
                    snapshot=snapshot,
                    hearing_date=_as_date(hearing),
                    is_current=True,
                )
                .order_by("-id")
                .first()
            )
        row = _add_proposal(
            tracking=tracking,
            snapshot=snapshot,
            procedure=linked,
            field_key=CourtFieldProposal.FieldKey.NEXT_HEARING_DATE,
            current_value=current_hearing,
            proposed_value=hearing,
            policy=CourtFieldProposal.ApplyPolicy.PROPOSE_UPDATE,
            reason="DATE_CONFLICT" if conflict else "HEARING_DATE",
            status=(
                CourtFieldProposal.Status.CONFLICT
                if conflict
                else CourtFieldProposal.Status.PENDING
            ),
        )
        if row:
            created.append(row)

    comparisons = [
        (
            CourtFieldProposal.FieldKey.COURT_CASE_NUMBER,
            _case_text(data, "courtCaseNumber"),
            (normalized.get("external_case_number") or "").strip(),
        ),
        (
            CourtFieldProposal.FieldKey.JUDGE_NAME,
            _case_text(data, "judgeName"),
            (normalized.get("judge_name") or "").strip(),
        ),
        (
            CourtFieldProposal.FieldKey.COURT,
            _case_text(data, "courtName") or (case.court or "").strip(),
            (normalized.get("court_name") or "").strip(),
        ),
        (
            CourtFieldProposal.FieldKey.FILING_DATE,
            _date_str(data.get("filingDate")),
            _date_str(normalized.get("filing_date")),
        ),
    ]
    for field_key, current_value, proposed_value in comparisons:
        row = _add_proposal(
            tracking=tracking,
            snapshot=snapshot,
            field_key=field_key,
            current_value=current_value,
            proposed_value=proposed_value,
            policy=CourtFieldProposal.ApplyPolicy.COMPARE_ONLY,
            reason="DISCREPANCY",
            status=CourtFieldProposal.Status.PENDING,
        )
        if row:
            created.append(row)
    return created


def _supersede(tracking: CourtTracking, external_event_id: str, fingerprint: str) -> CourtProcedure | None:
    if not external_event_id:
        return None
    current = (
        CourtProcedure.objects.filter(
            tracking=tracking,
            external_event_id=external_event_id,
            is_current=True,
        )
        .exclude(fingerprint=fingerprint)
        .order_by("-id")
        .first()
    )
    if current is None:
        return None
    current.is_current = False
    current.save(update_fields=["is_current", "modified"])
    return current


def _store_procedures(tracking, snapshot, normalized, detected_at) -> int:
    created = 0
    source = snapshot.source_reference
    for event in normalized.get("procedures") or []:
        fingerprint = event["fingerprint"]
        if CourtProcedure.objects.filter(tracking=tracking, fingerprint=fingerprint).exists():
            continue
        previous = _supersede(tracking, event.get("external_event_id") or "", fingerprint)
        CourtProcedure.objects.create(
            tracking=tracking,
            snapshot=snapshot,
            previous=previous,
            external_event_id=event.get("external_event_id") or "",
            fingerprint=fingerprint,
            event_type=event["event_type"],
            description=event["description"],
            event_date=_as_date(event.get("event_date")),
            hearing_date=_as_date(event.get("hearing_date")),
            source_reference=source,
            first_detected_at=detected_at,
            verification_status=CourtProcedure.VerificationStatus.DETECTED,
            is_current=True,
        )
        created += 1
    return created


def _recipient_ids(case: Case) -> list[int]:
    ids: list[int] = []
    if case.assigned_to_id:
        ids.append(case.assigned_to_id)
    ids.extend(case.assigned_attorneys.values_list("id", flat=True))
    seen = set()
    unique = []
    for item in ids:
        if item and item not in seen:
            seen.add(item)
            unique.append(item)
    return unique


def _notify_once(tracking: CourtTracking, fingerprint: str, title: str, message: str) -> int:
    sent = 0
    action = f"{case_action_url(tracking.case)}?tab=courtTracking"
    for recipient_id in _recipient_ids(tracking.case):
        try:
            with transaction.atomic():
                notice = CourtNotice.objects.create(
                    tracking=tracking,
                    recipient_id=recipient_id,
                    fingerprint=fingerprint[:128],
                )
        except IntegrityError:
            continue
        notification = create_notification(
            recipient_id,
            NotificationType.COURT_TRACKING_CHANGE,
            title,
            message,
            priority=NotificationPriority.HIGH,
            related_case_id=tracking.case_id,
            action_url=action,
            send_email=True,
        )
        notice.notification = notification
        notice.save(update_fields=["notification"])
        sent += 1
    return sent


def _notify_changes(tracking: CourtTracking, *, new_procedures: int, proposals: list[CourtFieldProposal]) -> None:
    reference = tracking.case.reference or str(tracking.case_id)
    if new_procedures:
        for procedure in CourtProcedure.objects.filter(tracking=tracking, is_current=True).order_by("-id")[:new_procedures]:
            when = procedure.event_date.isoformat() if procedure.event_date else ""
            _notify_once(
                tracking,
                f"proc:{procedure.fingerprint}",
                "Court tracking update",
                f"A verified court update was recorded on {reference}: {procedure.event_type} {when}".strip(),
            )
    for proposal in proposals:
        if proposal.status not in (
            CourtFieldProposal.Status.PENDING,
            CourtFieldProposal.Status.CONFLICT,
        ):
            continue
        _notify_once(
            tracking,
            f"proposal:{proposal.field_key}:{proposal.proposed_value}",
            "Court tracking update",
            f"A verified value for {proposal.field_key} on {reference} needs review.",
        )


def _write_log(
    tracking: CourtTracking,
    *,
    started_at,
    result: str,
    error_category: str,
    message: str,
    records_retrieved: int = 0,
    changes_detected: int = 0,
    http_status: int | None = None,
    mode: str = CourtSyncLog.Mode.MANUAL,
    user=None,
) -> CourtSyncLog:
    completed = _now()
    return CourtSyncLog.objects.create(
        tracking=tracking,
        started_at=started_at,
        completed_at=completed,
        result=result,
        error_category=error_category,
        http_status=http_status,
        records_retrieved=records_retrieved,
        changes_detected=changes_detected,
        retry_count=0,
        diagnostic=_clip(message),
        mode=mode,
        triggered_by=user if getattr(user, "pk", None) else None,
        confirms_no_developments=False,
    )


def _touch_tracking(tracking: CourtTracking, *, result: str, message: str, success: bool) -> None:
    tracking.last_synced_at = _now()
    tracking.last_error = "" if success else _clip(message)
    if success:
        tracking.last_successful_sync_at = tracking.last_synced_at
    if not tracking.is_enabled or not (tracking.external_case_number or "").strip():
        tracking.tracking_status = CourtTracking.TrackingStatus.NOT_CONFIGURED
    elif tracking.is_enabled:
        tracking.tracking_status = CourtTracking.TrackingStatus.MANUAL_REQUIRED
    tracking.save(
        update_fields=[
            "last_synced_at",
            "last_successful_sync_at",
            "last_error",
            "tracking_status",
            "modified",
        ]
    )


def ingest_normalized(
    tracking: CourtTracking,
    normalized: dict,
    *,
    user,
    source_reference: str,
    source_kind: str,
    mode: str = CourtSyncLog.Mode.MANUAL,
) -> SyncOutcome:
    """Store one immutable snapshot and any newly detected events."""
    if not isinstance(normalized, dict) or "procedures" not in normalized:
        started = _now()
        log = _write_log(
            tracking,
            started_at=started,
            result=CourtSyncLog.Result.FAILED,
            error_category=CourtSyncLog.ErrorCategory.VALIDATION,
            message="The retrieval payload was not a normalized dossier.",
            mode=mode,
            user=user,
        )
        _touch_tracking(tracking, result=log.result, message=log.diagnostic, success=False)
        return SyncOutcome(
            result=CourtSyncLog.Result.FAILED,
            message=log.diagnostic,
            error_category=log.error_category,
            changes_detected=0,
            records_retrieved=0,
            snapshot_id=None,
            log_id=log.id,
        )

    started = _now()
    previous = (
        tracking.snapshots.filter(retrieval_status=CourtSnapshot.RetrievalStatus.SUCCESS)
        .order_by("-retrieved_at", "-id")
        .first()
    )
    comparison = compare_procedures(
        previous.normalized_data if previous else None,
        normalized,
    )
    detected_at = _now()
    snapshot = CourtSnapshot.objects.create(
        tracking=tracking,
        retrieved_at=detected_at,
        normalized_data=normalized,
        comparison=comparison,
        source_reference=_clip(source_reference, 255),
        content_hash=content_hash(normalized),
        retrieval_status=CourtSnapshot.RetrievalStatus.SUCCESS,
        source_kind=source_kind,
        verified_by=user if source_kind == SOURCE_MANUAL and getattr(user, "pk", None) else None,
        verified_at=detected_at if source_kind == SOURCE_MANUAL else None,
    )
    new_procedures = _store_procedures(tracking, snapshot, normalized, detected_at)
    proposals = build_proposals(tracking, snapshot, normalized)
    changes = new_procedures + len(proposals)
    records = len(normalized.get("procedures") or [])
    if changes == 0:
        message = "Verification recorded. It matches the previous verified snapshot."
    else:
        message = "Verification recorded. Review the detected differences before changing the matter."
    log = _write_log(
        tracking,
        started_at=started,
        result=CourtSyncLog.Result.SUCCESS,
        error_category=CourtSyncLog.ErrorCategory.NONE,
        message=message,
        records_retrieved=records,
        changes_detected=changes,
        mode=mode,
        user=user,
    )
    _touch_tracking(tracking, result=log.result, message="", success=True)
    _notify_changes(tracking, new_procedures=new_procedures, proposals=proposals)
    _audit(
        tracking.case,
        user,
        "court_tracking_manual_entry" if source_kind == SOURCE_MANUAL else "court_tracking_sync",
        message,
        new_value={
            "snapshot_id": snapshot.id,
            "source_kind": source_kind,
            "changes_detected": changes,
        },
    )
    logger.info(
        "court_tracking ingest tracking=%s result=SUCCESS changes=%s",
        tracking.id,
        changes,
    )
    return SyncOutcome(
        result=CourtSyncLog.Result.SUCCESS,
        message=message,
        error_category=CourtSyncLog.ErrorCategory.NONE,
        changes_detected=changes,
        records_retrieved=records,
        snapshot_id=snapshot.id,
        log_id=log.id,
    )


def record_manual_entry(tracking: CourtTracking, payload: dict, user) -> SyncOutcome:
    if tracking.case.case_type != Case.CaseType.LITIGATION:
        raise CourtTrackingError("NOT_LITIGATION", "Only a litigation matter can be tracked.")
    if not tracking.is_enabled:
        raise CourtTrackingError("NOT_CONFIGURED", NOT_CONFIGURED_MESSAGE)
    normalized = normalize_manual_entry(tracking, payload)
    source_reference = _require_text(payload, "source_reference", limit=255) or (
        "mahakim.ma/suivi/dossier-suivi"
    )
    with transaction.atomic():
        locked = CourtTracking.objects.select_for_update().get(pk=tracking.pk)
        return ingest_normalized(
            locked,
            normalized,
            user=user,
            source_reference=source_reference,
            source_kind=SOURCE_MANUAL,
            mode=CourtSyncLog.Mode.MANUAL,
        )


def record_connector_result(
    tracking: CourtTracking,
    result: ConnectorResult,
    *,
    user,
    mode: str,
) -> SyncOutcome:
    started = _now()
    status = result.status
    if status == "SUCCESS":
        if not isinstance(result.normalized, dict):
            log = _write_log(
                tracking,
                started_at=started,
                result=CourtSyncLog.Result.FAILED,
                error_category=CourtSyncLog.ErrorCategory.PROVIDER,
                message="The connector returned a response that could not be read.",
                http_status=result.http_status,
                mode=mode,
                user=user,
            )
            _touch_tracking(tracking, result=log.result, message=log.diagnostic, success=False)
            return SyncOutcome(
                result=log.result,
                message=log.diagnostic,
                error_category=log.error_category,
                changes_detected=0,
                records_retrieved=0,
                snapshot_id=None,
                log_id=log.id,
            )
        return ingest_normalized(
            tracking,
            result.normalized,
            user=user,
            source_reference=result.source_reference,
            source_kind=CourtSnapshot.SourceKind.EXTERNAL_RETRIEVAL,
            mode=mode,
        )

    if status not in ("MANUAL_REQUIRED", "NOT_CONFIGURED", "FAILED"):
        status = "FAILED"
    category = result.error_category or (
        CourtSyncLog.ErrorCategory.MANUAL_REQUIRED
        if status == "MANUAL_REQUIRED"
        else CourtSyncLog.ErrorCategory.PROVIDER
    )
    message = result.message or (
        MANUAL_REQUIRED_MESSAGE if status == "MANUAL_REQUIRED" else "Retrieval failed."
    )
    log = _write_log(
        tracking,
        started_at=started,
        result=status,
        error_category=category,
        message=message,
        http_status=result.http_status,
        mode=mode,
        user=user,
    )
    _touch_tracking(tracking, result=status, message=message, success=False)
    logger.info("court_tracking sync tracking=%s result=%s", tracking.id, status)
    return SyncOutcome(
        result=status,
        message=message,
        error_category=category,
        changes_detected=0,
        records_retrieved=0,
        snapshot_id=None,
        log_id=log.id,
    )


def run_sync(tracking: CourtTracking, user, *, mode: str = CourtSyncLog.Mode.MANUAL) -> SyncOutcome:
    if tracking.case.case_type != Case.CaseType.LITIGATION:
        raise CourtTrackingError("NOT_LITIGATION", "Only a litigation matter can be tracked.")
    with transaction.atomic():
        locked = CourtTracking.objects.select_for_update().select_related("case").get(pk=tracking.pk)
        try:
            connector = get_connector(locked.provider)
        except LookupError:
            result = ConnectorResult(
                status="NOT_CONFIGURED",
                error_category="NOT_CONFIGURED",
                message=NOT_CONFIGURED_MESSAGE,
            )
        else:
            result = connector.fetch(locked)
        return record_connector_result(locked, result, user=user, mode=mode)


def accept_proposal(proposal: CourtFieldProposal, user) -> CourtFieldProposal:
    """Apply a validated nextHearingDate. Every other case field stays as it is."""
    date_conflict = False
    with transaction.atomic():
        proposal = (
            CourtFieldProposal.objects.select_for_update()
            .select_related("tracking__case")
            .get(pk=proposal.pk)
        )
        if proposal.status == CourtFieldProposal.Status.CONFLICT:
            date_conflict = True
        elif proposal.status != CourtFieldProposal.Status.PENDING:
            raise CourtTrackingError(
                "INVALID_STATE",
                "This proposal has already been decided.",
                status_code=409,
            )
        elif (
            proposal.apply_policy != CourtFieldProposal.ApplyPolicy.PROPOSE_UPDATE
            or proposal.field_key != CourtFieldProposal.FieldKey.NEXT_HEARING_DATE
        ):
            raise CourtTrackingError(
                "NOT_APPLICABLE",
                "This difference is shown for review and is not written onto the matter.",
            )
        else:
            case = Case.objects.select_for_update().get(pk=proposal.tracking.case_id)
            before = dict(case.case_specific_data or {})
            status_before = case.status
            if _date_order_conflict(before, proposal.proposed_value):
                proposal.status = CourtFieldProposal.Status.CONFLICT
                proposal.reason = "DATE_CONFLICT"
                proposal.save(update_fields=["status", "reason", "modified"])
                date_conflict = True
            else:
                updated = dict(before)
                updated["nextHearingDate"] = proposal.proposed_value
                for key in PROTECTED_JSON_KEYS:
                    if updated.get(key) != before.get(key):
                        raise CourtTrackingError(
                            "PROTECTED_FIELD",
                            "A protected litigation field was blocked.",
                        )
                case.case_specific_data = updated
                case.updated_by = user if getattr(user, "pk", None) else case.updated_by
                case.save(update_fields=["case_specific_data", "updated_by", "modified"])
                case.refresh_from_db(fields=["case_specific_data", "status"])
                if case.status != status_before:
                    raise CourtTrackingError(
                        "PROTECTED_FIELD",
                        "Case status cannot be changed from court tracking.",
                    )
                for key in PROTECTED_JSON_KEYS:
                    if (case.case_specific_data or {}).get(key) != before.get(key):
                        raise CourtTrackingError(
                            "PROTECTED_FIELD",
                            "A protected litigation field was blocked.",
                        )

                proposal.status = CourtFieldProposal.Status.ACCEPTED
                proposal.decided_by = user if getattr(user, "pk", None) else None
                proposal.decided_at = _now()
                proposal.save(update_fields=["status", "decided_by", "decided_at", "modified"])
                if proposal.procedure_id:
                    procedure = CourtProcedure.objects.select_for_update().get(pk=proposal.procedure_id)
                    procedure.verification_status = CourtProcedure.VerificationStatus.ACCEPTED
                    procedure.save(update_fields=["verification_status", "modified"])
                _audit(
                    case,
                    user,
                    "court_tracking_proposal_accepted",
                    "Accepted a verified next hearing date.",
                    previous_value={"nextHearingDate": before.get("nextHearingDate")},
                    new_value={"nextHearingDate": proposal.proposed_value, "proposal_id": proposal.id},
                )
    if date_conflict:
        raise CourtTrackingError(
            "DATE_CONFLICT",
            "This date conflicts with the matter's filing or first hearing date. "
            "Adjust the matter dates manually.",
            status_code=409,
        )
    return proposal


def reject_proposal(proposal: CourtFieldProposal, user) -> CourtFieldProposal:
    with transaction.atomic():
        proposal = CourtFieldProposal.objects.select_for_update().select_related("tracking__case").get(pk=proposal.pk)
        if proposal.status not in (
            CourtFieldProposal.Status.PENDING,
            CourtFieldProposal.Status.CONFLICT,
        ):
            raise CourtTrackingError(
                "INVALID_STATE",
                "This proposal has already been decided.",
                status_code=409,
            )
        proposal.status = CourtFieldProposal.Status.REJECTED
        proposal.decided_by = user if getattr(user, "pk", None) else None
        proposal.decided_at = _now()
        proposal.save(update_fields=["status", "decided_by", "decided_at", "modified"])
        if proposal.procedure_id:
            procedure = CourtProcedure.objects.select_for_update().get(pk=proposal.procedure_id)
            if procedure.verification_status == CourtProcedure.VerificationStatus.DETECTED:
                procedure.verification_status = CourtProcedure.VerificationStatus.REJECTED
                procedure.save(update_fields=["verification_status", "modified"])
        _audit(
            proposal.tracking.case,
            user,
            "court_tracking_proposal_rejected",
            "Rejected a court-tracking proposal.",
            new_value={"proposal_id": proposal.id, "field_key": proposal.field_key},
        )
        return proposal


def _audit(case, user, kind: str, message: str, *, previous_value=None, new_value=None) -> None:
    if not getattr(case, "cabinet_id", None):
        return
    from dashboard.models import ActivityLog

    ActivityLog.objects.create(
        cabinet_id=case.cabinet_id,
        kind=kind[:50],
        message=_clip(message, 255),
        actor=user if getattr(user, "pk", None) else None,
        entity_type="court_tracking",
        entity_id=str(case.id)[:64],
        previous_value=previous_value,
        new_value=new_value,
    )


def log_tracking_change(case, user, kind: str, message: str, new_value=None) -> None:
    _audit(case, user, kind, message, new_value=new_value)
