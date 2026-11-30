"""Structured-first retrieval over CaseAttachmentStructure (Phase 6.1)."""

from __future__ import annotations

import json
import re
from typing import Any

from django.conf import settings

from cases.models import CaseAttachmentIntelligence, CaseAttachmentStructure
from juria.constants import SourceKind
from juria.services.lexical import BM25Index
from juria.services.retrieval import (
    CONTEXT_CATEGORY_CASE_DOCUMENTS,
    _attachment_in_cabinet,
    authorized_source_rows,
)


def structure_hit_limit() -> int:
    return int(getattr(settings, "JURIA_DOCINTEL_STRUCTURE_HIT_LIMIT", 6) or 6)


def evidence_quote_chars() -> int:
    return int(getattr(settings, "JURIA_DOCINTEL_EVIDENCE_QUOTE_CHARS", 400) or 400)


_OBS_Q = re.compile(r"\b(observation|ocs|reviewer|returned\s*code|open|closed)\b", re.I)
_RFI_Q = re.compile(r"\b(rfi|transmittal|request\s+for\s+information)\b", re.I)
_INST_Q = re.compile(r"\b(instruction|0055|variation|sub-?clause|warranted)\b", re.I)
_CLAUSE_Q = re.compile(r"\b(clause|gcoc|contract|conditions)\b", re.I)
_REPORT_Q = re.compile(r"\b(report|finding|geotech|conclusion)\b", re.I)


def preferred_document_types(query: str) -> set[str] | None:
    """Optional metadata filter; None means no filter."""
    prefs: set[str] = set()
    if _OBS_Q.search(query or ""):
        prefs.add(CaseAttachmentIntelligence.DocumentType.OBSERVATION_SHEET)
    if _RFI_Q.search(query or ""):
        prefs.add(CaseAttachmentIntelligence.DocumentType.RFI_LETTER)
    if _INST_Q.search(query or ""):
        prefs.add(CaseAttachmentIntelligence.DocumentType.FORMAL_INSTRUCTION)
    if _CLAUSE_Q.search(query or ""):
        prefs.add(CaseAttachmentIntelligence.DocumentType.CONTRACT_GCOC)
    if _REPORT_Q.search(query or ""):
        prefs.add(CaseAttachmentIntelligence.DocumentType.TECHNICAL_REPORT)
    return prefs or None


def structure_to_search_text(struct: CaseAttachmentStructure) -> str:
    payload = struct.payload if isinstance(struct.payload, dict) else {}
    parts = [struct.schema_id, struct.record_key]
    for k, v in payload.items():
        if k in ("raw_row", "confidence", "extraction_method", "table_index", "row_index"):
            continue
        if isinstance(v, (list, dict)):
            parts.append(json.dumps(v, ensure_ascii=False))
        else:
            parts.append(str(v))
    return "\n".join(parts)


def compact_evidence(struct: CaseAttachmentStructure, page_quotes: dict[int, str]) -> str:
    """Compact facts + short page quotes — no LLM prose."""
    payload = struct.payload if isinstance(struct.payload, dict) else {}
    lines = [f"schema={struct.schema_id} key={struct.record_key}"]
    for k in (
        "observation_number",
        "reviewer",
        "comments",
        "source_references",
        "returned_codes",
        "status",
        "clause_id",
        "title",
        "text_span",
        "ref",
        "date",
        "rfi_no",
        "question_summary",
        "response_summary",
        "contract_no",
        "contractual_basis",
        "operative_text",
        "subject",
        "key_findings",
    ):
        if k not in payload or payload[k] in ("", None, [], {}):
            continue
        val = payload[k]
        if isinstance(val, list):
            val = "; ".join(str(x) for x in val[:8])
        lines.append(f"{k}: {str(val)[:500]}")
    quote_budget = evidence_quote_chars()
    for pn in struct.source_pages or []:
        try:
            n = int(pn)
        except (TypeError, ValueError):
            continue
        quote = (page_quotes.get(n) or "").strip()
        if quote:
            lines.append(f"[page {n} excerpt] {quote[:quote_budget]}")
    return "\n".join(lines)


def retrieve_structure_hits(
    project,
    query: str,
    *,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """
    Structured-first candidates from authorized CASE_DOCUMENT sources.

    Tenant isolation: same cabinet check + explicit CASE_DOCUMENT connect as page retrieval.
    """
    from cases.attachment_intelligence.docintel.metrics import docintel_enabled

    if not docintel_enabled():
        return []
    if getattr(project, "is_simple", False):
        return []

    limit = limit if limit is not None else structure_hit_limit()
    cabinet_id = getattr(project, "cabinet_id", None)
    prefs = preferred_document_types(query)

    candidates: list[dict[str, Any]] = []
    texts: list[str] = []

    for source in authorized_source_rows(project):
        if source.kind != SourceKind.CASE_DOCUMENT or not source.case_attachment_id:
            continue
        att = source.case_attachment
        if not att or not _attachment_in_cabinet(att, cabinet_id):
            continue
        try:
            intel = att.intelligence
        except CaseAttachmentIntelligence.DoesNotExist:
            continue
        if intel.structure_status != CaseAttachmentIntelligence.StructureStatus.READY:
            continue
        if prefs and intel.document_type not in prefs and intel.document_type != (
            CaseAttachmentIntelligence.DocumentType.UNKNOWN
        ):
            # Soft filter: still allow UNKNOWN; skip clearly other types when query is typed.
            continue

        page_quotes = {
            p.page_number: (p.extracted_text or "")[: evidence_quote_chars()]
            for p in intel.pages.only("page_number", "extracted_text")
        }
        title = att.display_name()
        case_obj = getattr(att, "case", None) or getattr(source, "case", None)
        case_id = case_obj.id if case_obj else None
        case_reference = getattr(case_obj, "reference", "") or ""

        for struct in intel.structures.all():
            search_text = structure_to_search_text(struct)
            if not search_text.strip():
                continue
            evidence = compact_evidence(struct, page_quotes)
            pages = struct.source_pages or []
            page = pages[0] if pages else None
            citation = f"{title} [{struct.schema_id}:{struct.record_key}]"
            if page:
                citation = f"{citation}, page {page}"
            candidates.append(
                {
                    "document": title,
                    "document_id": str(att.id),
                    "source_type": SourceKind.CASE_DOCUMENT,
                    "source_id": str(source.id),
                    "page": page,
                    "chunk": evidence[:1200],
                    "citation_label": citation,
                    "metadata": {
                        "project_id": str(project.id),
                        "cabinet_id": cabinet_id,
                        "case_id": case_id,
                        "case_reference": case_reference,
                        "attachment_id": att.id,
                        "context_category": CONTEXT_CATEGORY_CASE_DOCUMENTS,
                        "structure_id": struct.pk,
                        "schema_id": struct.schema_id,
                        "record_key": struct.record_key,
                        "document_type": intel.document_type,
                        "hit_kind": "structure",
                        "scorer": "bm25_structure",
                    },
                    "_search_text": search_text,
                }
            )
            texts.append(search_text)

    if not candidates:
        return []

    index = BM25Index.build(texts, ocr_fold=True)
    scores = index.scores(query, ocr_fold=True)
    for i, c in enumerate(candidates):
        c["relevance"] = round(float(scores[i]) + 0.15, 4)  # slight boost vs raw pages
        c.pop("_search_text", None)
    candidates.sort(key=lambda h: h["relevance"], reverse=True)
    return [c for c in candidates if c.get("relevance", 0) > 0][:limit]
