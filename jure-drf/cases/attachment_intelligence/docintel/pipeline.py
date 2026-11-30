"""Classify READY pages and persist deterministic CaseAttachmentStructure rows."""

from __future__ import annotations

import logging
from pathlib import Path

from django.db import transaction

from cases.models import (
    CaseAttachmentIntelligence,
    CaseAttachmentPage,
    CaseAttachmentStructure,
)

from .classifier import classify_document
from .metrics import docintel_enabled, structure_version, timed_stage
from .pymupdf_extract import extract_pdf_pages
from .structure_base import StructureRecord, payload_hash
from .structure_contract import extract_contract_records
from .structure_instruction import extract_instruction_records
from .structure_ocs import extract_observation_records
from .structure_report import extract_report_records
from .structure_rfi import extract_rfi_records

logger = logging.getLogger(__name__)


def run_docintel_for_intelligence(
    intelligence_id: int,
    *,
    force: bool = False,
    pdf_path: str | None = None,
) -> CaseAttachmentIntelligence:
    """
    Enrich pages (PyMuPDF tables/meta), classify, structure.

    No-op when JURIA_DOCINTEL_ENABLED is False (marks SKIPPED once).
    Never mutates the original FileField.
    """
    row = CaseAttachmentIntelligence.objects.select_related("attachment", "attachment__case").get(
        pk=intelligence_id
    )
    if not docintel_enabled():
        if row.structure_status == CaseAttachmentIntelligence.StructureStatus.PENDING:
            row.structure_status = CaseAttachmentIntelligence.StructureStatus.SKIPPED
            row.save(update_fields=["structure_status", "modified"])
        return row

    if (
        not force
        and row.structure_status == CaseAttachmentIntelligence.StructureStatus.READY
        and row.structure_version == structure_version()
        and row.structures.exists()
    ):
        return row

    if row.extraction_status != CaseAttachmentIntelligence.ExtractionStatus.READY:
        return row

    att = row.attachment
    cabinet_id = getattr(getattr(att, "case", None), "cabinet_id", None)

    try:
        with timed_stage(
            stage="structure",
            intelligence_id=row.pk,
            attachment_id=att.pk if att else None,
            cabinet_id=cabinet_id,
            page_count=row.pages.count(),
        ):
            return _run(row, force=force, pdf_path=pdf_path)
    except Exception:
        logger.exception("Docintel failed intelligence_id=%s", intelligence_id)
        row.refresh_from_db()
        row.structure_status = CaseAttachmentIntelligence.StructureStatus.FAILED
        row.save(update_fields=["structure_status", "modified"])
        return row


def _run(
    row: CaseAttachmentIntelligence,
    *,
    force: bool,
    pdf_path: str | None,
) -> CaseAttachmentIntelligence:
    path = pdf_path or _resolve_pdf_path(row)
    pymu_pages = extract_pdf_pages(path) if path else []
    by_num = {p.page_number: p for p in pymu_pages}

    pages = list(row.pages.order_by("page_number"))
    page_texts: list[str] = []
    has_tables = False

    with transaction.atomic():
        for page in pages:
            pe = by_num.get(page.page_number)
            updates: list[str] = []
            if pe:
                if pe.tables:
                    page.tables_json = pe.tables
                    has_tables = True
                    updates.append("tables_json")
                if pe.page_type:
                    page.page_type = pe.page_type
                    updates.append("page_type")
                if pe.content_kind:
                    page.content_kind = pe.content_kind
                    updates.append("content_kind")
                if pe.layout_meta:
                    page.layout_meta = pe.layout_meta
                    updates.append("layout_meta")
                # Prefer richer digital text from PyMuPDF when page was near-empty.
                if pe.text and pe.content_kind == "DIGITAL":
                    if len((page.extracted_text or "").strip()) < len(pe.text.strip()):
                        page.extracted_text = pe.text
                        page.character_count = len(pe.text)
                        updates.extend(["extracted_text", "character_count"])
            if updates:
                page.save(update_fields=list(dict.fromkeys(updates)))
            page_texts.append(page.extracted_text or "")
            if page.tables_json:
                has_tables = True

        filename = ""
        if row.attachment_id:
            filename = row.attachment.original_name or row.attachment.file.name or ""

        classification = classify_document(
            filename=filename,
            page_texts=page_texts,
            has_tables=has_tables,
        )
        row.document_type = classification.document_type
        row.document_type_confidence = classification.confidence
        row.classification_meta = classification.meta
        row.structure_version = structure_version()
        row.save(
            update_fields=[
                "document_type",
                "document_type_confidence",
                "classification_meta",
                "structure_version",
                "modified",
            ]
        )

        records = _structure_for_type(row.document_type, pages)
        _persist_structures(row, records, replace=True)
        row.structure_status = CaseAttachmentIntelligence.StructureStatus.READY
        row.save(update_fields=["structure_status", "modified"])
    return row


def _structure_for_type(
    document_type: str,
    pages: list[CaseAttachmentPage],
) -> list[StructureRecord]:
    page_pairs = [(p.page_number, p.extracted_text or "") for p in pages]
    if document_type == CaseAttachmentIntelligence.DocumentType.OBSERVATION_SHEET:
        tables_input = [
            (p.page_number, list(p.tables_json or []), p.extracted_text or "")
            for p in pages
        ]
        return extract_observation_records(pages_with_tables=tables_input)
    if document_type == CaseAttachmentIntelligence.DocumentType.CONTRACT_GCOC:
        return extract_contract_records(page_pairs)
    if document_type == CaseAttachmentIntelligence.DocumentType.RFI_LETTER:
        return extract_rfi_records(page_pairs)
    if document_type == CaseAttachmentIntelligence.DocumentType.FORMAL_INSTRUCTION:
        return extract_instruction_records(page_pairs)
    if document_type == CaseAttachmentIntelligence.DocumentType.TECHNICAL_REPORT:
        return extract_report_records(page_pairs)
    # UNKNOWN: try light heuristics in priority order; keep first non-empty.
    for fn in (
        lambda: extract_observation_records(
            pages_with_tables=[
                (p.page_number, list(p.tables_json or []), p.extracted_text or "")
                for p in pages
            ]
        ),
        lambda: extract_instruction_records(page_pairs),
        lambda: extract_rfi_records(page_pairs),
        lambda: extract_contract_records(page_pairs),
        lambda: extract_report_records(page_pairs),
    ):
        recs = fn()
        if recs:
            return recs
    return []


def _persist_structures(
    row: CaseAttachmentIntelligence,
    records: list[StructureRecord],
    *,
    replace: bool,
) -> None:
    if replace:
        row.structures.all().delete()
    if not records:
        return
    CaseAttachmentStructure.objects.bulk_create(
        [
            CaseAttachmentStructure(
                intelligence=row,
                schema_id=r.schema_id,
                record_key=r.record_key[:255],
                payload=r.payload,
                source_pages=r.source_pages,
                extraction_method=r.extraction_method,
                confidence=r.confidence,
                content_hash=payload_hash(r.payload),
            )
            for r in records
        ],
        ignore_conflicts=True,
    )


def _resolve_pdf_path(row: CaseAttachmentIntelligence) -> str | None:
    """Best-effort local path for PyMuPDF (derived OCR preferred for scanned)."""
    from django.core.files.storage import default_storage

    att = row.attachment
    if not att or not att.file:
        return None
    try:
        field = row.derived_ocr_file if row.derived_ocr_file else att.file
        name = getattr(field, "name", "") or ""
        if name and hasattr(default_storage, "path"):
            try:
                p = default_storage.path(name)
                if p and Path(p).is_file():
                    return p
            except Exception:
                pass
    except Exception:
        logger.warning("Could not resolve PDF path for docintel intelligence_id=%s", row.pk)
    return None


def run_docintel_with_materialized_pdf(
    intelligence_id: int,
    *,
    force: bool = False,
) -> CaseAttachmentIntelligence:
    """Materialize attachment PDF into a temp dir, then run docintel."""
    from cases.attachment_intelligence.files import materialize_upload, temporary_workdir

    row = CaseAttachmentIntelligence.objects.select_related("attachment").get(pk=intelligence_id)
    if not docintel_enabled():
        return run_docintel_for_intelligence(intelligence_id, force=force)

    att = row.attachment
    if not att or not att.file:
        return run_docintel_for_intelligence(intelligence_id, force=force)

    with temporary_workdir() as workdir:
        field = row.derived_ocr_file if row.derived_ocr_file else att.file
        dest = workdir / "docintel.pdf"
        try:
            materialize_upload(field, dest)
        except Exception:
            return run_docintel_for_intelligence(intelligence_id, force=force)
        return run_docintel_for_intelligence(
            intelligence_id, force=force, pdf_path=str(dest)
        )
