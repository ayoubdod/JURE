from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from cases.models import Case, CaseAttachment
from chat.models import ConversationMembership
from cases.reference import allocate_typed_reference
from consultations.models import ConsultationComment, ConsultationEvent, ConsultationRequest
from core.testing import api_client_for, create_cabinet_member, create_cabinet_owner, unique_test_phone
from notifications.models import Notification

User = get_user_model()


class ConsultationRequestWorkflowTests(APITestCase):
    def setUp(self):
        self.owner, self.cabinet = create_cabinet_owner(
            email="owner-portal@example.com", trade_name="Portal Firm"
        )
        self.lawyer = create_cabinet_member(
            self.cabinet, email="lawyer-portal@example.com", role="LAWYER"
        )
        self.client_user = User.objects.create_user(
            email="client-portal@example.com",
            password="testpass123",
            first_name="Client",
            last_name="One",
            phone=unique_test_phone(),
            country="FR",
        )
        self.client_user.cabinet = self.cabinet
        self.client_user.is_cabinet_member = False
        self.client_user.save(update_fields=["cabinet", "is_cabinet_member"])

        self.other_owner, self.other_cabinet = create_cabinet_owner(
            email="other-owner@example.com", trade_name="Other Firm"
        )
        self.other_client = User.objects.create_user(
            email="other-client@example.com",
            password="testpass123",
            first_name="Other",
            last_name="Client",
            phone=unique_test_phone(),
            country="FR",
        )
        self.other_client.cabinet = self.other_cabinet
        self.other_client.is_cabinet_member = False
        self.other_client.save(update_fields=["cabinet", "is_cabinet_member"])

        self.case = Case.objects.create(
            title="Commercial dispute",
            reference="L-2026-0001",
            description="Test case",
            court="Tribunal",
            cabinet=self.cabinet,
            client=self.client_user,
            case_type=Case.CaseType.LITIGATION,
            assigned_to=self.lawyer,
            created_by=self.owner,
        )

    def _create_request(self, api, **overrides):
        payload = {
            "subject": "Litige concernant un contrat commercial",
            "legalArea": "COMMERCIAL",
            "description": "Besoin d'avis sur un contrat fournisseur.",
            "preferredFormat": "CHAT",
            "preferredDatetime": "Semaine prochaine",
        }
        payload.update(overrides)
        return api.post("/api/v1/consultations/", payload, format="json")

    def test_client_creates_consultation_request(self):
        api = api_client_for(self.client_user)
        res = self._create_request(api)
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(res.data["status"], "SUBMITTED")
        self.assertTrue(res.data["reference"].startswith("CR-"))
        self.assertFalse(res.data["chatAvailable"])

    def test_client_cannot_see_other_client_request(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]

        other_api = api_client_for(self.other_client)
        res = other_api.get(f"/api/v1/consultations/{pk}/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_staff_cannot_see_other_cabinet_requests(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]

        other_staff = api_client_for(self.other_owner)
        res = other_staff.get(f"/api/v1/consultations/{pk}/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_internal_comments_hidden_from_client(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]

        staff = api_client_for(self.owner)
        staff.post(
            f"/api/v1/consultations/{pk}/comments/",
            {"content": "Internal note about supplier", "visibility": "INTERNAL"},
            format="json",
        )
        staff.post(
            f"/api/v1/consultations/{pk}/comments/",
            {"content": "We received your request.", "visibility": "CLIENT"},
            format="json",
        )

        res = api.get(f"/api/v1/consultations/{pk}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        contents = [c["content"] for c in res.data["comments"]]
        self.assertIn("We received your request.", contents)
        self.assertNotIn("Internal note about supplier", contents)

        staff_res = staff.get(f"/api/v1/consultations/{pk}/")
        staff_contents = [c["content"] for c in staff_res.data["comments"]]
        self.assertIn("Internal note about supplier", staff_contents)

    def test_assign_and_confirm_creates_chat(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]

        staff = api_client_for(self.owner)
        assign = staff.post(
            f"/api/v1/consultations/{pk}/assign/",
            {"lawyerId": self.lawyer.id},
            format="json",
        )
        self.assertEqual(assign.status_code, status.HTTP_200_OK, assign.data)
        self.assertEqual(assign.data["status"], "ASSIGNED")

        # Client must not have chat yet
        detail = api.get(f"/api/v1/consultations/{pk}/")
        self.assertFalse(detail.data["chatAvailable"])
        self.assertIsNone(detail.data["conversationId"])

        confirm = staff.post(f"/api/v1/consultations/{pk}/confirm/", {}, format="json")
        self.assertEqual(confirm.status_code, status.HTTP_200_OK, confirm.data)
        self.assertEqual(confirm.data["status"], "CONFIRMED")
        self.assertTrue(confirm.data["chatAvailable"])
        conv_id = confirm.data["conversationId"]
        self.assertIsNotNone(conv_id)

        self.assertTrue(
            ConversationMembership.objects.filter(
                conversation_id=conv_id, user=self.client_user, is_deleted=False
            ).exists()
        )
        self.assertTrue(
            ConversationMembership.objects.filter(
                conversation_id=conv_id, user=self.lawyer, is_deleted=False
            ).exists()
        )

        # Client can list the conversation
        chats = api.get("/api/v1/chat/conversations/")
        self.assertEqual(chats.status_code, status.HTTP_200_OK)
        raw = chats.data
        if isinstance(raw, dict) and "results" in raw:
            ids = [c["id"] for c in raw["results"]]
        else:
            ids = [c["id"] for c in raw]
        self.assertIn(conv_id, ids)

        # Notifications fired
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.client_user,
                notification_type="CONSULTATION_CONFIRMED",
            ).exists()
        )
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.lawyer,
                notification_type="CONSULTATION_ASSIGNED",
            ).exists()
        )

    def test_client_cannot_create_conversation_directly(self):
        api = api_client_for(self.client_user)
        res = api.post(
            "/api/v1/chat/conversations/",
            {"type": "direct", "participants": [self.lawyer.id]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_invalid_status_transition(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        staff = api_client_for(self.owner)
        res = staff.post(
            f"/api/v1/consultations/{pk}/set-status/",
            {"status": "COMPLETED"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_portal_cases_scoped_to_client(self):
        api = api_client_for(self.client_user)
        res = api.get("/api/v1/portal/cases/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = [c["id"] for c in res.data]
        self.assertIn(self.case.id, ids)

        other = api_client_for(self.other_client)
        res2 = other.get(f"/api/v1/portal/cases/{self.case.id}/")
        self.assertEqual(res2.status_code, status.HTTP_404_NOT_FOUND)

    def test_portal_dashboard(self):
        api = api_client_for(self.client_user)
        self._create_request(api)
        res = api.get("/api/v1/portal/dashboard/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(res.data["activeCasesCount"], 1)
        self.assertGreaterEqual(res.data["pendingConsultationsCount"], 1)
        self.assertEqual(res.data["firmName"], "Portal Firm")
        self.assertIn("upcomingAppointments", res.data)
        self.assertIn("recentNotifications", res.data)

    def test_portal_document_download_requires_client_visible(self):
        hidden = CaseAttachment.objects.create(
            case=self.case,
            file=SimpleUploadedFile("secret.pdf", b"%PDF-1.4 secret", content_type="application/pdf"),
            original_name="secret.pdf",
            uploaded_by=self.owner,
            client_visible=False,
        )
        shared = CaseAttachment.objects.create(
            case=self.case,
            file=SimpleUploadedFile("shared.pdf", b"%PDF-1.4 shared", content_type="application/pdf"),
            original_name="shared.pdf",
            uploaded_by=self.owner,
            client_visible=True,
        )
        api = api_client_for(self.client_user)
        denied = api.get(f"/api/v1/portal/cases/{self.case.id}/attachments/{hidden.id}/download/")
        self.assertEqual(denied.status_code, status.HTTP_404_NOT_FOUND)
        allowed = api.get(f"/api/v1/portal/cases/{self.case.id}/attachments/{shared.id}/download/")
        self.assertEqual(allowed.status_code, status.HTTP_200_OK)
        other = api_client_for(self.other_client)
        cross = other.get(f"/api/v1/portal/cases/{self.case.id}/attachments/{shared.id}/download/")
        self.assertEqual(cross.status_code, status.HTTP_404_NOT_FOUND)
        listed = api.get("/api/v1/portal/documents/")
        self.assertEqual(listed.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in listed.data}
        self.assertIn(shared.id, ids)
        self.assertNotIn(hidden.id, ids)
        detail = api.get(f"/api/v1/portal/cases/{self.case.id}/")
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertIsNone(detail.data.get("description"))
        doc_urls = {d["id"]: d["url"] for d in detail.data["documents"]}
        self.assertIn(f"/api/v1/portal/cases/{self.case.id}/attachments/{shared.id}/download/", doc_urls[shared.id])

    def test_attachment_upload(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        upload = SimpleUploadedFile("contrat.pdf", b"%PDF-1.4 test", content_type="application/pdf")
        res = api.post(
            f"/api/v1/consultations/{pk}/attachments/",
            {"file": upload},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(ConsultationRequest.objects.get(pk=pk).attachments.count(), 1)

    def _assign_and_confirm(self, pk):
        staff = api_client_for(self.owner)
        assign = staff.post(
            f"/api/v1/consultations/{pk}/assign/",
            {"lawyerId": self.lawyer.id},
            format="json",
        )
        self.assertEqual(assign.status_code, status.HTTP_200_OK, assign.data)
        confirm = staff.post(f"/api/v1/consultations/{pk}/confirm/", {}, format="json")
        self.assertEqual(confirm.status_code, status.HTTP_200_OK, confirm.data)
        return staff, confirm

    def _schedule_payload(self, **overrides):
        payload = {
            "consultationDate": "2026-12-02T15:00:00Z",
            "consultationType": "REACTIVE",
            "legalDomain": "OTHER",
            "format": "VIDEO",
            "videoLink": "https://meet.example.com/room",
            "durationMinutes": 45,
        }
        payload.update(overrides)
        return payload

    def test_submit_reuses_authenticated_client(self):
        before = User.objects.count()
        api = api_client_for(self.client_user)
        res = self._create_request(api)
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(User.objects.count(), before)
        created = ConsultationRequest.objects.get(pk=res.data["id"])
        self.assertEqual(created.client_id, self.client_user.id)
        self.assertEqual(created.cabinet_id, self.cabinet.id)
        self.assertNotIn("consultationCaseId", res.data)

    def test_confirm_is_idempotent_and_does_not_create_a_case(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        staff, first = self._assign_and_confirm(pk)
        self.assertEqual(first.data["status"], "CONFIRMED")
        self.assertIsNone(first.data["consultationCaseId"])
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 0)

        confirmed_at = first.data["confirmedAt"]
        confirmed_notifications = Notification.objects.filter(
            notification_type="CONSULTATION_CONFIRMED"
        ).count()
        second = staff.post(f"/api/v1/consultations/{pk}/confirm/", {}, format="json")
        self.assertEqual(second.status_code, status.HTTP_200_OK, second.data)
        self.assertEqual(second.data["confirmedAt"], confirmed_at)
        self.assertEqual(second.data["conversationId"], first.data["conversationId"])
        self.assertEqual(
            Notification.objects.filter(notification_type="CONSULTATION_CONFIRMED").count(),
            confirmed_notifications,
        )
        self.assertEqual(
            ConsultationEvent.objects.filter(
                consultation_id=pk,
                event_type=ConsultationEvent.EventType.CONFIRMED,
            ).count(),
            1,
        )
        self.assertEqual(
            ConsultationEvent.objects.filter(
                consultation_id=pk,
                event_type=ConsultationEvent.EventType.CHAT_ACTIVATED,
            ).count(),
            1,
        )
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 0)

    def test_schedule_requires_confirmation_and_valid_appointment(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        staff = api_client_for(self.owner)
        early = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(),
            format="json",
        )
        self.assertEqual(early.status_code, status.HTTP_400_BAD_REQUEST)

        self._assign_and_confirm(pk)
        chat_only = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(format="CHAT"),
            format="json",
        )
        self.assertEqual(chat_only.status_code, status.HTTP_400_BAD_REQUEST)
        missing_link = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(videoLink=""),
            format="json",
        )
        self.assertEqual(missing_link.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 0)
        self.assertEqual(ConsultationRequest.objects.get(pk=pk).status, "CONFIRMED")

    def test_schedule_creates_one_case_for_the_same_client(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        staff, _confirm = self._assign_and_confirm(pk)
        staff.post(
            f"/api/v1/consultations/{pk}/comments/",
            {"content": "Internal note", "visibility": "INTERNAL"},
            format="json",
        )
        users_before = User.objects.count()
        comments_before = ConsultationComment.objects.filter(consultation_id=pk).count()

        first = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(),
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        self.assertTrue(first.data["created"])
        case_id = first.data["consultationCase"]["id"]
        case = Case.objects.get(pk=case_id)
        self.assertEqual(case.case_type, Case.CaseType.CONSULTATION)
        self.assertEqual(case.client_id, self.client_user.id)
        self.assertEqual(case.cabinet_id, self.cabinet.id)
        self.assertEqual(case.assigned_to_id, self.lawyer.id)
        self.assertEqual(case.title, "Litige concernant un contrat commercial")
        data = case.case_specific_data
        self.assertEqual(data["outcome"], "SCHEDULED")
        self.assertEqual(data["format"], "VIDEO")
        self.assertEqual(data["consultationType"], "REACTIVE")
        self.assertEqual(data["legalDomain"], "OTHER")
        self.assertEqual(data["customLegalDomain"], "COMMERCIAL")
        self.assertEqual(data["legalQuestion"], "Besoin d'avis sur un contrat fournisseur.")
        self.assertEqual(data["durationMinutes"], 45)
        self.assertTrue(case.reference.startswith("C-"))
        request_row = ConsultationRequest.objects.get(pk=pk)
        self.assertEqual(request_row.status, "CONFIRMED")
        self.assertEqual(request_row.consultation_case_id, case.id)
        self.assertEqual(request_row.comments.count(), comments_before)
        self.assertEqual(case.attachments.count(), 0)
        self.assertEqual(User.objects.count(), users_before)
        self.assertEqual(
            ConsultationEvent.objects.filter(
                consultation_id=pk,
                event_type=ConsultationEvent.EventType.SCHEDULED,
            ).count(),
            1,
        )
        scheduled_note = Notification.objects.get(
            recipient=self.client_user,
            notification_type="CONSULTATION_SCHEDULED",
        )
        self.assertIn("https://meet.example.com/room", scheduled_note.message)
        self.assertIn(request_row.subject, scheduled_note.title)
        client_view = api.get(f"/api/v1/consultations/{pk}/")
        self.assertEqual(client_view.status_code, status.HTTP_200_OK, client_view.data)
        self.assertEqual(client_view.data["appointment"]["format"], "VIDEO")
        self.assertEqual(
            client_view.data["appointment"]["videoLink"],
            "https://meet.example.com/room",
        )
        self.assertEqual(client_view.data["appointment"]["durationMinutes"], 45)
        self.assertNotIn("consultationCaseId", client_view.data)

        same = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(),
            format="json",
        )
        self.assertEqual(same.status_code, status.HTTP_200_OK, same.data)
        self.assertFalse(same.data["created"])
        self.assertFalse(same.data["updated"])
        self.assertEqual(same.data["consultationCase"]["id"], case_id)
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 1)
        self.assertEqual(
            ConsultationEvent.objects.filter(
                consultation_id=pk,
                event_type=ConsultationEvent.EventType.SCHEDULED,
            ).count(),
            1,
        )
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.client_user,
                notification_type="CONSULTATION_SCHEDULED",
            ).count(),
            1,
        )

        update_payload = self._schedule_payload(
            consultationType="PREVENTIVE",
            legalDomain="LABOR",
            format="PHONE",
            phoneNumber="+212600000011",
        )
        update_payload.pop("videoLink", None)
        changed = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            update_payload,
            format="json",
        )
        self.assertEqual(changed.status_code, status.HTTP_200_OK, changed.data)
        self.assertFalse(changed.data["created"])
        self.assertTrue(changed.data["updated"])
        self.assertEqual(changed.data["consultationCase"]["id"], case_id)
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 1)
        case.refresh_from_db()
        self.assertEqual(case.case_specific_data["consultationType"], "PREVENTIVE")
        self.assertEqual(case.case_specific_data["legalDomain"], "LABOR")
        self.assertEqual(case.case_specific_data["format"], "PHONE")
        self.assertEqual(case.case_specific_data["phoneNumber"], "+212600000011")
        self.assertNotIn("videoLink", case.case_specific_data)
        self.assertEqual(
            ConsultationEvent.objects.filter(
                consultation_id=pk,
                event_type=ConsultationEvent.EventType.SCHEDULED,
            ).count(),
            2,
        )
        updated_note = Notification.objects.get(
            recipient=self.client_user,
            notification_type="CONSULTATION_APPOINTMENT_UPDATED",
        )
        self.assertIn("+212600000011", updated_note.message)
        self.assertIn(request_row.subject, updated_note.title)

    def test_schedule_rejects_client_from_another_cabinet(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api)
        pk = created.data["id"]
        staff, _confirm = self._assign_and_confirm(pk)
        row = ConsultationRequest.objects.get(pk=pk)
        row.client = self.other_client
        row.save(update_fields=["client"])
        res = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(),
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Case.objects.filter(case_type=Case.CaseType.CONSULTATION).count(), 0)
        self.assertIsNone(ConsultationRequest.objects.get(pk=pk).consultation_case_id)

    def test_workspace_feed_unifies_requests_and_consultations(self):
        api = api_client_for(self.client_user)
        created = self._create_request(api, subject="Portal intake alpha")
        pk = created.data["id"]
        direct = Case.objects.create(
            title="Cabinet intake beta",
            reference=allocate_typed_reference(self.cabinet, Case.CaseType.CONSULTATION),
            description="Opened by the cabinet",
            court="",
            cabinet=self.cabinet,
            client=self.client_user,
            case_type=Case.CaseType.CONSULTATION,
            assigned_to=self.lawyer,
            created_by=self.owner,
            case_specific_data={
                "consultationType": "PREVENTIVE",
                "legalDomain": "CORPORATE",
                "consultationDate": "2026-12-01T10:00:00+00:00",
                "format": "PHONE",
                "legalQuestion": "Opened by the cabinet",
                "durationMinutes": 60,
                "outcome": "SCHEDULED",
                "phoneNumber": "+212600000099",
            },
        )
        Case.objects.create(
            title="Other cabinet consultation",
            reference=allocate_typed_reference(self.other_cabinet, Case.CaseType.CONSULTATION),
            description="Hidden",
            court="",
            cabinet=self.other_cabinet,
            client=self.other_client,
            case_type=Case.CaseType.CONSULTATION,
            case_specific_data={"outcome": "SCHEDULED"},
            created_by=self.other_owner,
        )

        staff = api_client_for(self.owner)
        listed = staff.get("/api/v1/consultations/workspace/")
        self.assertEqual(listed.status_code, status.HTTP_200_OK, listed.data)
        keys = {row["key"] for row in listed.data["results"]}
        self.assertIn(f"request:{pk}", keys)
        self.assertIn(f"case:{direct.id}", keys)
        self.assertTrue(all(row["reference"] != "Hidden" and row["title"] != "Other cabinet consultation" for row in listed.data["results"]))
        by_key = {row["key"]: row for row in listed.data["results"]}
        self.assertEqual(by_key[f"request:{pk}"]["origin"], "portal")
        self.assertEqual(by_key[f"request:{pk}"]["stage"], "received")
        self.assertEqual(by_key[f"case:{direct.id}"]["origin"], "cabinet")
        self.assertEqual(by_key[f"case:{direct.id}"]["stage"], "scheduled")
        self.assertEqual(listed.data["stageCounts"]["received"], 1)
        self.assertEqual(listed.data["stageCounts"]["scheduled"], 1)

        self._assign_and_confirm(pk)
        scheduled = staff.post(
            f"/api/v1/consultations/{pk}/schedule/",
            self._schedule_payload(),
            format="json",
        )
        self.assertEqual(scheduled.status_code, status.HTTP_200_OK, scheduled.data)
        case_id = scheduled.data["consultationCase"]["id"]
        again = staff.get("/api/v1/consultations/workspace/", {"stage": "scheduled"})
        self.assertEqual(again.status_code, status.HTTP_200_OK, again.data)
        again_keys = {row["key"] for row in again.data["results"]}
        self.assertNotIn(f"request:{pk}", again_keys)
        self.assertIn(f"case:{case_id}", again_keys)
        portal_row = next(row for row in again.data["results"] if row["key"] == f"case:{case_id}")
        self.assertEqual(portal_row["origin"], "portal")
        self.assertEqual(portal_row["requestId"], pk)
        self.assertTrue(portal_row["requestReference"].startswith("CR-"))
        self.assertEqual(portal_row["clientId"], self.client_user.id)
        self.assertEqual(again.data["stageCounts"]["received"], 0)
        self.assertEqual(again.data["stageCounts"]["scheduled"], 2)

        found = staff.get("/api/v1/consultations/workspace/", {"search": "alpha"})
        self.assertEqual(found.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [row["key"] for row in found.data["results"]],
            [f"case:{case_id}"],
        )

        denied = api_client_for(self.client_user).get("/api/v1/consultations/workspace/")
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)
        anonymous = self.client.get("/api/v1/consultations/workspace/")
        self.assertEqual(anonymous.status_code, status.HTTP_401_UNAUTHORIZED)
        other = api_client_for(self.other_owner).get("/api/v1/consultations/workspace/")
        self.assertEqual(other.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [row["title"] for row in other.data["results"]],
            ["Other cabinet consultation"],
        )
