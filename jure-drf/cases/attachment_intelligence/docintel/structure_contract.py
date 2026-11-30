"""Deterministic GCOC / contract clause extraction → contract_gcoc.v1."""

from __future__ import annotations

import re

from .schemas import SCHEMA_CONTRACT_GCOC
from .structure_base import StructureRecord

_CLAUSE_HEAD = re.compile(
    r"(?m)^\s*((?:\d+\.)+\d*|\d+)\s+([A-Z][A-Za-z0-9 ,/\-]{2,100})\s*$"
)


def extract_contract_records(pages: list[tuple[int, str]]) -> list[StructureRecord]:
    records: list[StructureRecord] = []
    # Walk page by page to keep source_pages accurate.
    for page_no, text in pages:
        matches = list(_CLAUSE_HEAD.finditer(text or ""))
        if not matches:
            continue
        for i, m in enumerate(matches):
            clause_id = m.group(1).strip()
            title = m.group(2).strip()
            start = m.end()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(text or "")
            span = (text or "")[start:end].strip()[:2000]
            records.append(
                StructureRecord(
                    schema_id=SCHEMA_CONTRACT_GCOC,
                    record_key=clause_id[:120],
                    payload={
                        "clause_id": clause_id,
                        "title": title,
                        "text_span": span,
                        "page": page_no,
                        "parent_clause": ".".join(clause_id.split(".")[:-1]) if "." in clause_id else "",
                    },
                    source_pages=[page_no],
                    extraction_method="RULE",
                    confidence=0.75,
                )
            )
    # Deduplicate by clause_id keeping first occurrence.
    seen: set[str] = set()
    uniq: list[StructureRecord] = []
    for r in records:
        if r.record_key in seen:
            continue
        seen.add(r.record_key)
        uniq.append(r)
    return uniq
