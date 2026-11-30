"""Deterministic formal instruction structuring → formal_instruction.v1."""

from __future__ import annotations

import re

from .schemas import SCHEMA_FORMAL_INSTRUCTION
from .structure_base import StructureRecord, find_dates, find_refs

_CONTRACT_NO = re.compile(r"\bContract\s*(?:No\.?|Number)?\s*[:#]?\s*([A-Z0-9\-/]+)", re.I)
_BASIS = re.compile(r"\b(Sub-?Clause|Clause)\s*([0-9]+(?:\.[0-9]+)*)", re.I)


def extract_instruction_records(pages: list[tuple[int, str]]) -> list[StructureRecord]:
    if not pages:
        return []
    text = "\n".join(t for _, t in pages)
    page_nos = [p for p, _ in pages]
    dates = find_dates(text)
    refs = find_refs(text)
    c_m = _CONTRACT_NO.search(text)
    basis = [f"{m.group(1)} {m.group(2)}" for m in _BASIS.finditer(text)]
    # Operative body: prefer text after "hereby" / "notifies"
    operative = text
    for marker in ("hereby notifies", "hereby instruct", "shall be excavated", "reference is further"):
        idx = text.lower().find(marker)
        if idx >= 0:
            operative = text[idx : idx + 1200]
            break
    key = next((r for r in refs if "0055" in r or "LET" in r.upper()), None) or (
        f"instruction-{dates[0]}" if dates else f"instruction-p{page_nos[0]}"
    )
    return [
        StructureRecord(
            schema_id=SCHEMA_FORMAL_INSTRUCTION,
            record_key=str(key)[:200],
            payload={
                "ref": str(key),
                "date": dates[0] if dates else "",
                "contract_no": c_m.group(1) if c_m else "",
                "from": "",
                "to": "",
                "subject": _subject_line(text),
                "contractual_basis": list(dict.fromkeys(basis))[:12],
                "operative_text": operative.strip()[:2000],
                "pages": page_nos[:20],
            },
            source_pages=page_nos[:20],
            extraction_method="RULE",
            confidence=0.72,
        )
    ]


def _subject_line(text: str) -> str:
    for ln in (text or "").splitlines():
        s = ln.strip()
        if len(s) < 12:
            continue
        if re.search(r"subject|regarding|instruction|boundary|warranted", s, re.I):
            return s[:240]
    return (text or "").strip().splitlines()[0][:240] if text else ""
