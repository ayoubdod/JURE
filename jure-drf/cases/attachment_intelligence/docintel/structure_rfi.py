"""Deterministic RFI / letter structuring → rfi_letter.v1."""

from __future__ import annotations

import re

from .schemas import SCHEMA_RFI_LETTER
from .structure_base import StructureRecord, find_dates, find_refs

_RFI_NO = re.compile(r"\bRFI[\s\-#:]*([0-9]{1,4})\b", re.I)
_TRANS = re.compile(r"\b(?:Transmittal|TS)[\s\-#:]*([A-Z0-9\-/]+)\b", re.I)


def extract_rfi_records(pages: list[tuple[int, str]]) -> list[StructureRecord]:
    if not pages:
        return []
    text = "\n".join(t for _, t in pages)
    page_nos = [p for p, _ in pages]
    rfi_m = _RFI_NO.search(text)
    trans_m = _TRANS.search(text)
    dates = find_dates(text)
    refs = find_refs(text)
    rfi_no = rfi_m.group(1) if rfi_m else ""
    key = f"RFI-{rfi_no}" if rfi_no else (refs[0] if refs else f"rfi-p{page_nos[0]}")
    # Heuristic Q/A split
    question = ""
    response = ""
    lower = text.lower()
    if "question" in lower:
        q_idx = lower.find("question")
        question = text[q_idx : q_idx + 600].strip()
    if "response" in lower or "reply" in lower:
        r_idx = lower.find("response")
        if r_idx < 0:
            r_idx = lower.find("reply")
        response = text[r_idx : r_idx + 600].strip()
    if not question:
        question = text[:500].strip()
    return [
        StructureRecord(
            schema_id=SCHEMA_RFI_LETTER,
            record_key=key[:200],
            payload={
                "ref": refs[0] if refs else key,
                "date": dates[0] if dates else "",
                "rfi_no": rfi_no,
                "transmittal_no": trans_m.group(1) if trans_m else "",
                "question_summary": question[:500],
                "response_summary": response[:500],
                "related_instruction_refs": [r for r in refs if "LET" in r.upper() or "0055" in r][:8],
                "pages": page_nos[:20],
            },
            source_pages=page_nos[:20],
            extraction_method="RULE",
            confidence=0.7,
        )
    ]
