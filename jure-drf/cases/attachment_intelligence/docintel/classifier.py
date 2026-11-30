"""Document-type and page-type classification (deterministic)."""

from __future__ import annotations

import re
from dataclasses import dataclass

from cases.models import CaseAttachmentIntelligence as Intel


@dataclass(frozen=True)
class DocClassification:
    document_type: str
    confidence: float
    meta: dict


_OCS_HINTS = re.compile(
    r"\b(observation\s*(no|number|#)|ocs\b|returned\s*code|open\s*/\s*closed|"
    r"reviewer|observation\s*sheet)\b",
    re.I,
)
_RFI_HINTS = re.compile(
    r"\b(rfi\b|request\s+for\s+information|transmittal|egis\s+response)\b",
    re.I,
)
_INSTRUCTION_HINTS = re.compile(
    r"\b(formal\s+instruction|engineer.?s?\s+instruction|further\s+warranted|"
    r"sub-?clause\s*15\.1|notification\s+of\s+further)\b",
    re.I,
)
_CONTRACT_HINTS = re.compile(
    r"\b(general\s+conditions\s+of\s+contract|gcoc\b|particular\s+conditions|"
    r"clause\s+\d+|design,\s*build,\s*operate)\b",
    re.I,
)
_REPORT_HINTS = re.compile(
    r"\b(geotech|report|comments|technical\s+report|investigation)\b",
    re.I,
)


def classify_document(
    *,
    filename: str,
    page_texts: list[str],
    has_tables: bool = False,
) -> DocClassification:
    name = (filename or "").lower()
    head = "\n".join((page_texts or [])[:3])
    blob = f"{name}\n{head}"

    scores: dict[str, float] = {
        Intel.DocumentType.OBSERVATION_SHEET: 0.0,
        Intel.DocumentType.RFI_LETTER: 0.0,
        Intel.DocumentType.FORMAL_INSTRUCTION: 0.0,
        Intel.DocumentType.CONTRACT_GCOC: 0.0,
        Intel.DocumentType.TECHNICAL_REPORT: 0.0,
        Intel.DocumentType.UNKNOWN: 0.1,
    }

    if _OCS_HINTS.search(blob) or ("observation" in name and has_tables):
        scores[Intel.DocumentType.OBSERVATION_SHEET] += 0.55
    if has_tables and _OCS_HINTS.search(head):
        scores[Intel.DocumentType.OBSERVATION_SHEET] += 0.25
    if _RFI_HINTS.search(blob) or "rfi" in name:
        scores[Intel.DocumentType.RFI_LETTER] += 0.5
    if _INSTRUCTION_HINTS.search(blob) or "instruction" in name or "0055" in name:
        scores[Intel.DocumentType.FORMAL_INSTRUCTION] += 0.55
    if _CONTRACT_HINTS.search(blob) or "contract" in name or "gcoc" in name:
        scores[Intel.DocumentType.CONTRACT_GCOC] += 0.5
    if _REPORT_HINTS.search(blob) or "report" in name:
        scores[Intel.DocumentType.TECHNICAL_REPORT] += 0.4

    best = max(scores.items(), key=lambda kv: kv[1])
    doc_type, conf = best
    if conf < 0.35:
        doc_type, conf = Intel.DocumentType.UNKNOWN, conf
    return DocClassification(
        document_type=doc_type,
        confidence=round(min(conf, 0.99), 3),
        meta={"scores": scores, "filename": filename[:200]},
    )
