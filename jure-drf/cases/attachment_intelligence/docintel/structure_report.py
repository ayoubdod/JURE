"""Light technical report structuring → technical_report.v1."""

from __future__ import annotations

import re

from .schemas import SCHEMA_TECHNICAL_REPORT
from .structure_base import StructureRecord

_SECTION = re.compile(r"(?m)^\s*(\d+(?:\.\d+)*)\s+([A-Z][^\n]{3,100})\s*$")


def extract_report_records(pages: list[tuple[int, str]]) -> list[StructureRecord]:
    if not pages:
        return []
    page_nos = [p for p, _ in pages]
    title = ""
    for _, text in pages[:2]:
        for ln in (text or "").splitlines():
            if len(ln.strip()) > 10:
                title = ln.strip()[:200]
                break
        if title:
            break
    sections: list[dict] = []
    for page_no, text in pages:
        for m in _SECTION.finditer(text or ""):
            sections.append(
                {
                    "id": m.group(1),
                    "title": m.group(2).strip()[:160],
                    "page": page_no,
                }
            )
            if len(sections) >= 40:
                break
        if len(sections) >= 40:
            break
    findings = []
    blob = "\n".join(t for _, t in pages[:5])
    for pat in (r"(?i)conclusion[s]?:?\s*(.{20,300})", r"(?i)finding[s]?:?\s*(.{20,300})"):
        m = re.search(pat, blob)
        if m:
            findings.append(m.group(1).strip()[:300])
    return [
        StructureRecord(
            schema_id=SCHEMA_TECHNICAL_REPORT,
            record_key=(title or f"report-p{page_nos[0]}")[:200],
            payload={
                "title": title,
                "sections": sections,
                "key_findings": findings,
                "pages": page_nos[:30],
            },
            source_pages=page_nos[:30],
            extraction_method="RULE",
            confidence=0.65,
        )
    ]
