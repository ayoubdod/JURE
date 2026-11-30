"""
Phase 6.1 — document intelligence: structurizers, ACL, structured-first retrieval.
"""

from __future__ import annotations

import uuid
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings

from cabinets.models import Cabinet
from cases.attachment_intelligence.docintel.classifier import classify_document
from cases.attachment_intelligence.docintel.pipeline import run_docintel_for_intelligence
from cases.attachment_intelligence.docintel.schemas import (
    SCHEMA_CONTRACT_GCOC,
    SCHEMA_FORMAL_INSTRUCTION,
    SCHEMA_OBSERVATION_SHEET,
    SCHEMA_RFI_LETTER,
)
from cases.attachment_intelligence.docintel.structure_contract import extract_contract_records
from cases.attachment_intelligence.docintel.structure_instruction import (
    extract_instruction_records,
)
from cases.attachment_intelligence.docintel.structure_ocs import extract_observation_records
from cases.attachment_intelligence.docintel.structure_rfi import extract_rfi_records
from cases.models import (
    Case,
    CaseAttachment,
    CaseAttachmentIntelligence,
    CaseAttachmentPage,
    CaseAttachmentStructure,
)
from juria.constants import OcrStatus, SourceKind
from juria.services.context_engine import resolve_prompt_context
from juria.services.retrieval import retrieve_for_query
from juria.services.sources import connect_case, connect_case_documents
from juria.services.workspace import create_project

User = get_user_model()


def _phone():
    return f"+3361{uuid.uuid4().int % 10**7:07d}"


def _owner(email: str):
    user = User.objects.create_user(
        email=email,
        password="testpass123",
        first_name="Test",
        last_name="Lawyer",
        phone=_phone(),
        country="FR",
    )
    cabinet = Cabinet.objects.create(
        owner=user,
        trade_name="Cab",
        business_address="1 Rue Test",
    )
    user.cabinet = cabinet
    user.is_cabinet_member = True
    user.role = "OWNER"
    user.save(update_fields=["cabinet", "is_cabinet_member", "role"])
    return user, cabinet


def _case(cabinet, user, *, title="Matter", reference=None):
    return Case.objects.create(
        cabinet=cabinet,
        created_by=user,
        assigned_to=user,
        title=title,
        description="Desc",
        court="",
        reference=reference or f"C-{uuid.uuid4().hex[:8].upper()}",
        case_type=Case.CaseType.CONSULTATION,
        status=Case.CaseStatus.OPEN,
        case_specific_data={
            "consultationType": "PREVENTIVE",
            "legalDomain": "CORPORATE",
            "consultationDate": "2026-08-26T10:00:00",
            "durationMinutes": 60,
            "format": "VIDEO",
            "legalQuestion": "Q?",
            "outcome": "SCHEDULED",
        },
    )


def _attachment(case, user, name: str) -> CaseAttachment:
    att = CaseAttachment(case=case, uploaded_by=user, original_name=name)
    att.file.save(name, ContentFile(b"%PDF-1.4 placeholder"), save=True)
    return att


def _ready_pages(att, pages, **extra) -> CaseAttachmentIntelligence:
    intel, _ = CaseAttachmentIntelligence.objects.update_or_create(
        attachment=att,
        defaults={
            "extraction_status": CaseAttachmentIntelligence.ExtractionStatus.READY,
            "ocr_status": extra.get("ocr_status", OcrStatus.NOT_NEEDED),
            "is_scanned": extra.get("is_scanned", False),
            "page_count": len(pages),
            "total_extracted_chars": sum(len(item[1]) for item in pages),
            "extraction_version": "1",
            "content_hash": uuid.uuid4().hex,
            "structure_status": CaseAttachmentIntelligence.StructureStatus.PENDING,
        },
    )
    CaseAttachmentPage.objects.filter(intelligence=intel).delete()
    objs = []
    for item in pages:
        num, text, method = item[0], item[1], item[2]
        tables = item[3] if len(item) > 3 else []
        objs.append(
            CaseAttachmentPage(
                intelligence=intel,
                page_number=num,
                extracted_text=text,
                extraction_method=method,
                character_count=len(text),
                tables_json=tables or [],
                content_kind=extra.get("content_kind", CaseAttachmentPage.ContentKind.DIGITAL),
            )
        )
    CaseAttachmentPage.objects.bulk_create(objs)
    return intel


class StructurizerUnitTests(TestCase):
    def test_ocs_table_extract(self):
        tables = [
            [
                ["Observation No.", "Reviewer", "Comments", "Source", "Code", "Status"],
                ["OBS-01", "A. Smith", "Missing seal detail", "DWG-100", "A", "Open"],
                ["OBS-02", "B. Jones", "Resolved note", "Spec 4.2", "B", "Closed"],
            ]
        ]
        recs = extract_observation_records(
            pages_with_tables=[(1, tables, "Observation sheet OCS")]
        )
        self.assertEqual(len(recs), 2)
        self.assertEqual(recs[0].schema_id, SCHEMA_OBSERVATION_SHEET)
        self.assertEqual(recs[0].payload["observation_number"], "OBS-01")
        self.assertEqual(recs[0].payload["status"], "OPEN")
        self.assertEqual(recs[1].payload["status"], "CLOSED")
        self.assertEqual(recs[0].extraction_method, "TABLE")

    def test_ocs_ocr_text_fallback(self):
        text = (
            "Observation No. | Reviewer | Comments | Source | Code | Status\n"
            "OBS-9 | Inspector | Crack at joint | Dwg A1 | C | Open\n"
        )
        recs = extract_observation_records(pages_with_tables=[(2, [], text)])
        self.assertGreaterEqual(len(recs), 1)
        self.assertEqual(recs[0].extraction_method, "OCR")
        self.assertLess(recs[0].confidence, 0.7)

    def test_contract_clauses(self):
        pages = [
            (
                1,
                "1.1 Definitions\nMeans the contract.\n\n1.2 Interpretation\nWords include.\n",
            )
        ]
        recs = extract_contract_records(pages)
        self.assertGreaterEqual(len(recs), 2)
        self.assertEqual(recs[0].schema_id, SCHEMA_CONTRACT_GCOC)
        self.assertEqual(recs[0].payload["clause_id"], "1.1")

    def test_rfi_and_instruction(self):
        rfi_pages = [
            (
                1,
                "RFI 12\nTransmittal TS-99\nDate 12 January 2024\nQuestion: Confirm depth?\n"
                "Response: Excavate to rock.\nRef LET-0073/2024",
            )
        ]
        rfi = extract_rfi_records(rfi_pages)
        self.assertEqual(len(rfi), 1)
        self.assertEqual(rfi[0].schema_id, SCHEMA_RFI_LETTER)
        self.assertEqual(rfi[0].payload["rfi_no"], "12")

        inst_pages = [
            (
                1,
                "Formal Instruction LET-0055/2024\nContract No. ABC-1\n"
                "Sub-Clause 15.1\nhereby notifies the Contractor of further warranted excavation.",
            )
        ]
        inst = extract_instruction_records(inst_pages)
        self.assertEqual(len(inst), 1)
        self.assertEqual(inst[0].schema_id, SCHEMA_FORMAL_INSTRUCTION)
        self.assertIn("15.1", " ".join(inst[0].payload["contractual_basis"]))

    def test_classifier_ocs_and_instruction(self):
        ocs = classify_document(
            filename="OCS_Sheet.pdf",
            page_texts=["Observation No. Reviewer Comments Returned Code Open/Closed"],
            has_tables=True,
        )
        self.assertEqual(
            ocs.document_type,
            CaseAttachmentIntelligence.DocumentType.OBSERVATION_SHEET,
        )
        fi = classify_document(
            filename="Formal_Instruction_0055.pdf",
            page_texts=["Notification of further warranted works under Sub-Clause 15.1"],
            has_tables=False,
        )
        self.assertEqual(
            fi.document_type,
            CaseAttachmentIntelligence.DocumentType.FORMAL_INSTRUCTION,
        )


@override_settings(JURIA_ENABLED=True, JURIA_DOCINTEL_ENABLED=True)
class DocIntelPipelineAndRetrievalTests(TestCase):
    def setUp(self):
        self.user, self.cabinet = _owner("p61-owner@test.com")
        self.case = _case(self.cabinet, self.user, title="OCS Matter", reference="C-OCS-1")
        self.project = create_project(
            cabinet=self.cabinet,
            owner=self.user,
            name="DocIntel Project",
            linked_case=self.case,
            preferred_language="en",
            jurisdiction_code="QA",
        )
        connect_case(self.project, self.case, self.user)

    def test_pipeline_structures_ocs(self):
        att = _attachment(self.case, self.user, "observation_sheet.pdf")
        tables = [
            [
                ["Observation No.", "Reviewer", "Comments", "Source", "Code", "Status"],
                ["OBS-10", "Lead", "Missing detail on boundary", "DWG-55", "A", "Open"],
            ]
        ]
        intel = _ready_pages(
            att,
            [
                (
                    1,
                    "Observation sheet OCS Reviewer Comments Status Open",
                    CaseAttachmentPage.ExtractionMethod.NATIVE,
                    tables,
                )
            ],
        )
        with patch(
            "cases.attachment_intelligence.docintel.pipeline.extract_pdf_pages",
            return_value=[],
        ):
            out = run_docintel_for_intelligence(intel.pk, force=True)
        out.refresh_from_db()
        self.assertEqual(
            out.document_type,
            CaseAttachmentIntelligence.DocumentType.OBSERVATION_SHEET,
        )
        self.assertEqual(out.structure_status, CaseAttachmentIntelligence.StructureStatus.READY)
        self.assertGreaterEqual(out.structures.count(), 1)
        row = out.structures.first()
        self.assertEqual(row.schema_id, SCHEMA_OBSERVATION_SHEET)
        self.assertEqual(row.payload.get("observation_number"), "OBS-10")

    def test_structured_first_retrieval_and_compact_evidence(self):
        att = _attachment(self.case, self.user, "ocs_grid.pdf")
        tables = [
            [
                ["Observation No.", "Reviewer", "Comments", "Source", "Code", "Status"],
                ["OBS-77", "QA", "Open observation on seal", "Spec-9", "R", "Open"],
            ]
        ]
        intel = _ready_pages(
            att,
            [
                (
                    1,
                    "Observation sheet with many filler words " * 40,
                    CaseAttachmentPage.ExtractionMethod.NATIVE,
                    tables,
                )
            ],
        )
        with patch(
            "cases.attachment_intelligence.docintel.pipeline.extract_pdf_pages",
            return_value=[],
        ):
            run_docintel_for_intelligence(intel.pk, force=True)
        connect_case_documents(self.project, [att.id], self.user)

        hits = retrieve_for_query(self.project, "observation open seal reviewer")
        self.assertTrue(hits)
        struct_hits = [h for h in hits if (h.get("metadata") or {}).get("hit_kind") == "structure"]
        self.assertTrue(struct_hits)
        chunk = struct_hits[0]["chunk"]
        self.assertIn("OBS-77", chunk)
        self.assertLess(len(chunk), 2000)

        ctx = resolve_prompt_context(self.project, "observation open seal reviewer", language="en")
        self.assertIn("structured:", ctx["retrieved_block"])
        # Token / size benchmark: structured path should stay compact vs raw page dump.
        raw_page = intel.pages.first().extracted_text
        self.assertLess(len(ctx["retrieved_block"]), len(raw_page) * 3 + 5000)

    def test_bm25_fallback_when_no_structure_match(self):
        att = _attachment(self.case, self.user, "contract_gcoc.pdf")
        intel = _ready_pages(
            att,
            [
                (
                    1,
                    "1.1 Definitions\nMeans the Employer.\n\nUniqueTokenXYZ99 liquidated damages apply.",
                    CaseAttachmentPage.ExtractionMethod.NATIVE,
                )
            ],
        )
        with patch(
            "cases.attachment_intelligence.docintel.pipeline.extract_pdf_pages",
            return_value=[],
        ):
            run_docintel_for_intelligence(intel.pk, force=True)
        connect_case_documents(self.project, [att.id], self.user)
        hits = retrieve_for_query(self.project, "UniqueTokenXYZ99 liquidated damages")
        self.assertTrue(hits)
        # Even if structure misses the nonce, page BM25 should still hit.
        blob = " ".join(h.get("chunk") or "" for h in hits)
        self.assertIn("UniqueTokenXYZ99", blob)

    def test_cross_cabinet_structure_denied(self):
        other_user, other_cab = _owner("p61-other@test.com")
        other_case = _case(other_cab, other_user, title="Other", reference="C-OTHER")
        att = _attachment(other_case, other_user, "secret_ocs.pdf")
        tables = [
            [
                ["Observation No.", "Reviewer", "Comments", "Source", "Code", "Status"],
                ["SECRET-1", "X", "secret observation text", "D1", "A", "Open"],
            ]
        ]
        intel = _ready_pages(
            att,
            [
                (
                    1,
                    "Observation sheet secret observation text",
                    CaseAttachmentPage.ExtractionMethod.NATIVE,
                    tables,
                )
            ],
        )
        with patch(
            "cases.attachment_intelligence.docintel.pipeline.extract_pdf_pages",
            return_value=[],
        ):
            run_docintel_for_intelligence(intel.pk, force=True)
        # Attempt to connect foreign attachment should not expose via our project.
        # Even if a rogue source row existed, cabinet check must deny.
        from juria.models import JuriaProjectSource

        JuriaProjectSource.objects.create(
            project=self.project,
            kind=SourceKind.CASE_DOCUMENT,
            case_attachment=att,
            case=other_case,
            added_by=self.user,
        )
        hits = retrieve_for_query(self.project, "secret observation text")
        for h in hits:
            self.assertNotIn("SECRET-1", h.get("chunk") or "")
            self.assertNotEqual(str(h.get("document_id")), str(att.id))

    def test_scanned_and_mixed_page_metadata(self):
        att = _attachment(self.case, self.user, "mixed_scan.pdf")
        intel = _ready_pages(
            att,
            [
                (
                    1,
                    "Digital cover letter with Formal Instruction LET-0055/2024 Sub-Clause 15.1 hereby notifies",
                    CaseAttachmentPage.ExtractionMethod.NATIVE,
                ),
                (
                    2,
                    "Scanned OCR body of the same instruction with contractual basis",
                    CaseAttachmentPage.ExtractionMethod.OCR,
                ),
            ],
            is_scanned=True,
            ocr_status=OcrStatus.COMPLETED,
            content_kind=CaseAttachmentPage.ContentKind.MIXED,
        )
        p2 = intel.pages.get(page_number=2)
        p2.content_kind = CaseAttachmentPage.ContentKind.SCANNED
        p2.page_type = CaseAttachmentPage.PageType.TEXT
        p2.save(update_fields=["content_kind", "page_type"])
        with patch(
            "cases.attachment_intelligence.docintel.pipeline.extract_pdf_pages",
            return_value=[],
        ):
            out = run_docintel_for_intelligence(intel.pk, force=True)
        out.refresh_from_db()
        self.assertEqual(
            out.document_type,
            CaseAttachmentIntelligence.DocumentType.FORMAL_INSTRUCTION,
        )
        self.assertEqual(out.structure_status, CaseAttachmentIntelligence.StructureStatus.READY)
        self.assertGreaterEqual(out.structures.count(), 1)
        self.assertEqual(
            out.pages.get(page_number=2).content_kind,
            CaseAttachmentPage.ContentKind.SCANNED,
        )

    @override_settings(JURIA_DOCINTEL_ENABLED=False)
    def test_disabled_flag_skips_structure_hits(self):
        att = _attachment(self.case, self.user, "ocs_off.pdf")
        CaseAttachmentStructure.objects.create(
            intelligence=_ready_pages(
                att,
                [
                    (
                        1,
                        "Observation sheet filler",
                        CaseAttachmentPage.ExtractionMethod.NATIVE,
                    )
                ],
            ),
            schema_id=SCHEMA_OBSERVATION_SHEET,
            record_key="OBS-OFF",
            payload={"observation_number": "OBS-OFF", "comments": "should not retrieve"},
            source_pages=[1],
            extraction_method="TABLE",
            confidence=0.9,
        )
        intel = att.intelligence
        intel.structure_status = CaseAttachmentIntelligence.StructureStatus.READY
        intel.document_type = CaseAttachmentIntelligence.DocumentType.OBSERVATION_SHEET
        intel.save(update_fields=["structure_status", "document_type", "modified"])
        connect_case_documents(self.project, [att.id], self.user)
        hits = retrieve_for_query(self.project, "OBS-OFF observation")
        struct_hits = [h for h in hits if (h.get("metadata") or {}).get("hit_kind") == "structure"]
        self.assertEqual(struct_hits, [])
