import inspect
import uuid

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from cabinets.models import Cabinet
from cases.models import Case
from cases.validators import validate_litigation_data
from dashboard.models import ActivityLog
from notifications.models import Notification
from tasks.models import Appointment

from court_tracking.connectors import ConnectorResult, ManualMahakimConnector, get_connector
from court_tracking.models import CourtProcedure, CourtSnapshot, CourtSyncLog, CourtTracking
from court_tracking.services import record_connector_result

User = get_user_model()


def _phone():
    return f"+3361{uuid.uuid4().int % 10**7:07d}"


def _cabinet_user(email, role="OWNER", *, owner=True):
    user = User.objects.create_user(
        email=email,
        password="testpass123",
        first_name="Test",
        last_name="Lawyer",
        phone=_phone(),
        country="FR",
    )
    if owner:
        cabinet = Cabinet.objects.create(
            owner=user,
            trade_name="Cabinet",
            business_address="1 Rue",
        )
        user.cabinet = cabinet
        user.is_cabinet_member = True
        user.role = role
        user.save(update_fields=["cabinet", "is_cabinet_member", "role"])
        return user, cabinet
    return user, None


def _member(cabinet, email, role):
    user = User.objects.create_user(
        email=email,
        password="testpass123",
        first_name="Member",
        last_name=role,
        phone=_phone(),
        country="FR",
        cabinet=cabinet,
        is_cabinet_member=True,
        role=role,
    )
    return user


LITIGATION_DATA = {
    "litigationType": "CIVIL",
    "clientRole": "PLAINTIFF",
    "opposingParty": "Reda Touil",
    "jurisdiction": "FIRST_INSTANCE",
    "courtSpecialty": "NORMAL",
    "chamber": "CIVIL",
    "courtCaseNumber": "123/2026",
    "courtName": "TPI Casablanca",
    "judgeName": "M. RADI",
    "filingDate": "2026-03-01",
    "firstHearingDate": "2026-03-10",
    "nextHearingDate": "2026-03-20",
    "statuteOfLimitationsDate": "2027-03-01",
    "legalArguments": "Keep this text",
    "priority": "MEDIUM",
    "customMarker": "preserve-me",
}


def _litigation(cabinet, user, **kwargs):
    defaults = {
        "case_type": Case.CaseType.LITIGATION,
        "cabinet": cabinet,
        "assigned_to": user,
        "title": "Mahakim matter",
        "description": "Facts stay on the case",
        "court": "TPI Casablanca",
        "reference": f"L-{uuid.uuid4().hex[:8].upper()}",
        "status": Case.CaseStatus.OPEN,
        "case_specific_data": dict(LITIGATION_DATA),
    }
    defaults.update(kwargs)
    return Case.objects.create(**defaults)


HEARING = {
    "event_type": "HEARING",
    "description": "Audience de mise en état",
    "event_date": "2026-04-15",
    "hearing_date": "2026-04-15",
    "external_event_id": "H1",
}


class ConnectorTests(TestCase):
    def test_manual_connector_does_not_retrieve(self):
        source = inspect.getsource(ManualMahakimConnector)
        module_source = inspect.getsource(__import__("court_tracking.connectors", fromlist=["connectors"]))
        for token in ("playwright", "httpx", "urlopen", "requests."):
            self.assertNotIn(token, module_source)
            self.assertNotIn(token, source)
        tracking = CourtTracking(external_case_number="123/2026", is_enabled=True, provider="MAHAKIM")
        result = get_connector("MAHAKIM").fetch(tracking)
        self.assertEqual(result.status, "MANUAL_REQUIRED")
        self.assertIsNone(result.normalized)
        self.assertIn("does not mean the court file is unchanged", result.message)

    def test_missing_number_is_not_configured(self):
        tracking = CourtTracking(external_case_number="", is_enabled=True)
        result = ManualMahakimConnector().fetch(tracking)
        self.assertEqual(result.status, "NOT_CONFIGURED")


class CourtTrackingAPITests(APITestCase):
    def setUp(self):
        self.user, self.cabinet = _cabinet_user("owner-court@test.com")
        self.viewer = _member(self.cabinet, "viewer-court@test.com", "VIEWER")
        self.colleague = _member(self.cabinet, "lawyer-court@test.com", "LAWYER")
        self.case = _litigation(self.cabinet, self.user)
        self.case.assigned_attorneys.add(self.colleague)
        self.other_user, self.other_cabinet = _cabinet_user("other-court@test.com")
        self.other_case = _litigation(self.other_cabinet, self.other_user, title="Other firm")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _connect(self, case=None):
        response = self.client.post(
            reverse("court-tracking-list"),
            {
                "case": (case or self.case).id,
                "external_case_number": "123/2026",
                "court_name": "TPI Casablanca",
                "jurisdiction": "FIRST_INSTANCE",
                "city": "Casablanca",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return response.data

    def _entry(self, tracking_id, **overrides):
        payload = {
            "source_reference": "mahakim.ma/suivi/dossier-suivi",
            "external_case_number": "123/2026",
            "court_name": "TPI Casablanca",
            "judge_name": "M. RADI",
            "next_hearing_date": "2026-04-15",
            "procedures": [HEARING],
        }
        payload.update(overrides)
        return self.client.post(
            reverse("court-tracking-manual-entry", args=[tracking_id]),
            payload,
            format="json",
        )

    def test_only_litigation_and_no_duplicates(self):
        consultation = _litigation(
            self.cabinet,
            self.user,
            case_type=Case.CaseType.CONSULTATION,
            case_specific_data={},
            title="Consult",
        )
        denied = self.client.post(
            reverse("court-tracking-list"),
            {"case": consultation.id, "external_case_number": "1"},
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_400_BAD_REQUEST)
        created = self._connect()
        self.assertEqual(created["provider"], "MAHAKIM")
        self.assertEqual(created["tracking_status"], "MANUAL_REQUIRED")
        again = self.client.post(
            reverse("court-tracking-list"),
            {"case": self.case.id, "external_case_number": "123/2026"},
            format="json",
        )
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(
            ActivityLog.objects.filter(kind="court_tracking_created", entity_id=str(self.case.id)).exists()
        )

    def test_tenant_isolation(self):
        own = self._connect()
        self._connect_as_other = None
        other_client = APIClient()
        other_client.force_authenticate(self.other_user)
        hidden = other_client.get(reverse("court-tracking-detail", args=[own["id"]]))
        self.assertEqual(hidden.status_code, status.HTTP_404_NOT_FOUND)
        listing = other_client.get(reverse("court-tracking-list"))
        self.assertEqual(listing.data["count"], 0)
        stolen = other_client.post(
            reverse("court-tracking-list"),
            {"case": self.case.id, "external_case_number": "999"},
            format="json",
        )
        self.assertEqual(stolen.status_code, status.HTTP_400_BAD_REQUEST)

    def test_viewer_can_read_but_not_write(self):
        created = self._connect()
        viewer = APIClient()
        viewer.force_authenticate(self.viewer)
        read = viewer.get(reverse("court-tracking-detail", args=[created["id"]]))
        self.assertEqual(read.status_code, status.HTTP_200_OK)
        for url in (
            reverse("court-tracking-sync", args=[created["id"]]),
            reverse("court-tracking-manual-entry", args=[created["id"]]),
        ):
            denied = viewer.post(url, {}, format="json")
            self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

    def test_sync_is_manual_required_and_not_a_clearance(self):
        created = self._connect()
        response = self.client.post(reverse("court-tracking-sync", args=[created["id"]]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["result"], "MANUAL_REQUIRED")
        self.assertFalse(response.data["confirms_no_developments"])
        self.assertIsNone(response.data["snapshot_id"])
        self.assertEqual(CourtSnapshot.objects.count(), 0)
        log = CourtSyncLog.objects.get(pk=response.data["log_id"])
        self.assertEqual(log.result, "MANUAL_REQUIRED")
        self.assertFalse(log.confirms_no_developments)

    def test_manual_entry_records_verifier_and_preserves_case(self):
        created = self._connect()
        before = dict(self.case.case_specific_data)
        response = self._entry(created["id"])
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["result"], "SUCCESS")
        self.assertEqual(response.data["source_kind"], "MANUAL_VERIFICATION")
        self.assertEqual(response.data["verified_by"], self.user.id)
        self.assertIsNotNone(response.data["verified_at"])
        self.assertFalse(response.data["confirms_no_developments"])
        self.case.refresh_from_db()
        self.assertEqual(self.case.case_specific_data, before)
        self.assertEqual(self.case.status, Case.CaseStatus.OPEN)
        snapshot = CourtSnapshot.objects.get(pk=response.data["snapshot_id"])
        snapshot.normalized_data = {"tamper": True}
        with self.assertRaises(ValidationError):
            snapshot.save()
        procedure = CourtProcedure.objects.get(tracking_id=created["id"])
        procedure.description = "rewritten"
        with self.assertRaises(ValidationError):
            procedure.save()

    def test_duplicate_events_absent_events_and_modifications(self):
        created = self._connect()
        first = self._entry(
            created["id"],
            procedures=[
                HEARING,
                {
                    "event_type": "OTHER",
                    "description": "Le texte contient le mot jugement sans être une décision",
                    "event_date": "2026-04-01",
                    "external_event_id": "N1",
                },
            ],
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        self.assertEqual(CourtProcedure.objects.filter(event_type="JUDGMENT").count(), 0)
        self.assertEqual(CourtProcedure.objects.filter(event_type="OTHER").count(), 1)
        again = self._entry(created["id"])
        self.assertEqual(again.status_code, status.HTTP_200_OK)
        self.assertEqual(CourtProcedure.objects.filter(external_event_id="H1").count(), 1)
        self.assertEqual(CourtProcedure.objects.filter(external_event_id="N1", is_current=True).count(), 1)
        latest = CourtSnapshot.objects.order_by("-id").first()
        self.assertIn(
            CourtProcedure.objects.get(external_event_id="N1").fingerprint,
            latest.comparison["absent"],
        )
        changed = self._entry(
            created["id"],
            procedures=[
                {
                    **HEARING,
                    "description": "Audience renvoyée",
                    "event_type": "POSTPONEMENT",
                }
            ],
        )
        self.assertEqual(changed.status_code, status.HTTP_200_OK)
        original = CourtProcedure.objects.get(external_event_id="H1", event_type="HEARING")
        revision = CourtProcedure.objects.get(external_event_id="H1", event_type="POSTPONEMENT")
        self.assertFalse(original.is_current)
        self.assertEqual(original.description, "Audience de mise en état")
        self.assertTrue(revision.is_current)
        self.assertEqual(revision.previous_id, original.id)

    def test_accept_merges_only_next_hearing_date(self):
        created = self._connect()
        self._entry(created["id"])
        proposal_id = (
            self.client.get(reverse("court-tracking-proposals", args=[created["id"]])).data["results"][0]["id"]
        )
        # The hearing proposal is the applicable one; pick it explicitly.
        proposals = self.client.get(reverse("court-tracking-proposals", args=[created["id"]])).data["results"]
        hearing = next(row for row in proposals if row["field_key"] == "nextHearingDate")
        appointments = Appointment.objects.count()
        response = self.client.post(
            reverse("court-tracking-accept-proposal", kwargs={"pk": created["id"], "proposal_id": hearing["id"]})
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.case.refresh_from_db()
        data = self.case.case_specific_data
        self.assertEqual(data["nextHearingDate"], "2026-04-15")
        self.assertEqual(data["legalArguments"], "Keep this text")
        self.assertEqual(data["clientRole"], "PLAINTIFF")
        self.assertEqual(data["opposingParty"], "Reda Touil")
        self.assertEqual(data["customMarker"], "preserve-me")
        self.assertEqual(data["firstHearingDate"], "2026-03-10")
        self.assertEqual(self.case.status, Case.CaseStatus.OPEN)
        self.assertEqual(Appointment.objects.count(), appointments)
        self.assertTrue(
            ActivityLog.objects.filter(kind="court_tracking_proposal_accepted", entity_id=str(self.case.id)).exists()
        )
        self.assertNotEqual(proposal_id, None)

    def test_date_conflict_is_flagged_and_not_written(self):
        created = self._connect()
        response = self._entry(created["id"], next_hearing_date="2026-03-05", procedures=[])
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        proposals = self.client.get(
            reverse("court-tracking-proposals", args=[created["id"]]),
            {"status": "CONFLICT"},
        ).data["results"]
        self.assertEqual(proposals[0]["field_key"], "nextHearingDate")
        denied = self.client.post(
            reverse(
                "court-tracking-accept-proposal",
                kwargs={"pk": created["id"], "proposal_id": proposals[0]["id"]},
            )
        )
        self.assertEqual(denied.status_code, status.HTTP_409_CONFLICT)
        self.case.refresh_from_db()
        self.assertEqual(self.case.case_specific_data["nextHearingDate"], "2026-03-20")

    def test_compare_only_fields_cannot_be_accepted_and_reject_keeps_data(self):
        created = self._connect()
        self._entry(created["id"], judge_name="Another Judge", next_hearing_date="2026-03-20", procedures=[])
        proposals = self.client.get(reverse("court-tracking-proposals", args=[created["id"]])).data["results"]
        judge = next(row for row in proposals if row["field_key"] == "judgeName")
        denied = self.client.post(
            reverse(
                "court-tracking-accept-proposal",
                kwargs={"pk": created["id"], "proposal_id": judge["id"]},
            )
        )
        self.assertEqual(denied.status_code, status.HTTP_400_BAD_REQUEST)
        self.case.refresh_from_db()
        self.assertEqual(self.case.case_specific_data["judgeName"], "M. RADI")
        rejected = self.client.post(
            reverse(
                "court-tracking-reject-proposal",
                kwargs={"pk": created["id"], "proposal_id": judge["id"]},
            )
        )
        self.assertEqual(rejected.status_code, status.HTTP_200_OK, rejected.data)
        self.case.refresh_from_db()
        self.assertEqual(self.case.case_specific_data["judgeName"], "M. RADI")
        self.assertEqual(self.case.status, Case.CaseStatus.OPEN)

    def test_notification_idempotency(self):
        created = self._connect()
        first = self._entry(created["id"])
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        first_count = Notification.objects.filter(notification_type="COURT_TRACKING_CHANGE").count()
        self.assertGreaterEqual(first_count, 2)
        recipients = set(
            Notification.objects.filter(notification_type="COURT_TRACKING_CHANGE").values_list(
                "recipient_id", flat=True
            )
        )
        self.assertEqual(recipients, {self.user.id, self.colleague.id})
        second = self._entry(created["id"])
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertEqual(
            Notification.objects.filter(notification_type="COURT_TRACKING_CHANGE").count(),
            first_count,
        )

    def test_failed_and_malformed_results_create_no_snapshot(self):
        created = self._connect()
        tracking = CourtTracking.objects.get(pk=created["id"])
        failed = record_connector_result(
            tracking,
            ConnectorResult(
                status="FAILED",
                error_category="PROVIDER",
                message="Portal unavailable",
                http_status=503,
            ),
            user=self.user,
            mode="MANUAL",
        )
        self.assertEqual(failed.result, "FAILED")
        self.assertFalse(failed.confirms_no_developments)
        malformed = record_connector_result(
            tracking,
            ConnectorResult(status="SUCCESS", message="Unreadable payload", normalized=["not", "a", "dossier"]),
            user=self.user,
            mode="AUTOMATIC",
        )
        self.assertEqual(malformed.result, "FAILED")
        self.assertEqual(CourtSnapshot.objects.filter(tracking=tracking).count(), 0)
        self.assertIsNone(tracking.last_successful_sync_at or None)
        tracking.refresh_from_db()
        self.assertIsNone(tracking.last_successful_sync_at)

    def test_automatic_sync_does_not_invent_a_clear_file(self):
        from court_tracking.services import run_sync

        created = self._connect()
        tracking = CourtTracking.objects.get(pk=created["id"])
        outcome = run_sync(tracking, self.user, mode="AUTOMATIC")
        self.assertEqual(outcome.result, "MANUAL_REQUIRED")
        self.assertFalse(outcome.confirms_no_developments)
        self.assertEqual(CourtSnapshot.objects.count(), 0)

    def test_command_is_a_noop_for_closed_matters(self):
        self._connect()
        self.case.status = Case.CaseStatus.CLOSED
        self.case.save(update_fields=["status"])
        call_command("sync_court_tracking")
        self.assertEqual(CourtSnapshot.objects.count(), 0)
        self.assertEqual(CourtSyncLog.objects.count(), 0)

    def test_existing_litigation_create_and_date_rules_still_hold(self):
        payload = {
            "caseType": "LITIGATION",
            "title": "Regression matter",
            "description": "Existing workflow",
            "reference": f"REG-{uuid.uuid4().hex[:6].upper()}",
            "court": "TPI",
            "case_specific_data": {
                "litigationType": "CIVIL",
                "clientRole": "DEFENDANT",
                "opposingParty": "Other",
                "jurisdiction": "FIRST_INSTANCE",
                "courtSpecialty": "NORMAL",
                "chamber": "CIVIL",
                "courtCaseNumber": "9/2026",
                "filingDate": "2026-01-01",
                "firstHearingDate": "2026-01-02",
                "nextHearingDate": "2026-01-03",
                "statuteOfLimitationsDate": "2026-12-01",
                "legalArguments": "Argument",
                "priority": "HIGH",
            },
        }
        response = self.client.post(reverse("case-list"), payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["case_specific_data"]["legalArguments"], "Argument")
        with self.assertRaises(ValidationError):
            validate_litigation_data(
                {
                    **payload["case_specific_data"],
                    "filingDate": "2026-02-01",
                    "firstHearingDate": "2026-01-01",
                }
            )

    def test_viewer_cannot_accept(self):
        created = self._connect()
        self._entry(created["id"])
        hearing = next(
            row
            for row in self.client.get(reverse("court-tracking-proposals", args=[created["id"]])).data["results"]
            if row["field_key"] == "nextHearingDate"
        )
        viewer = APIClient()
        viewer.force_authenticate(self.viewer)
        denied = viewer.post(
            reverse(
                "court-tracking-accept-proposal",
                kwargs={"pk": created["id"], "proposal_id": hearing["id"]},
            )
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)
        history = viewer.get(reverse("court-tracking-history", args=[created["id"]]))
        self.assertEqual(history.status_code, status.HTTP_200_OK)
        self.assertEqual(history.data["count"], 1)
