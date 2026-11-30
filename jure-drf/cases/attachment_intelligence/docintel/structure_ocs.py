"""Deterministic OCS / observation sheet table extraction → observation_sheet.v1."""

from __future__ import annotations

import re
from typing import Any

from .schemas import SCHEMA_OBSERVATION_SHEET
from .structure_base import StructureRecord

# Header synonyms → canonical field
_HEADER_MAP: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"obs(ervation)?[\s_.#-]*(no|num|number|#)?", re.I), "observation_number"),
    (re.compile(r"reviewer|reviewed\s*by|inspector", re.I), "reviewer"),
    (re.compile(r"comment|observation\s*text|description|finding", re.I), "comments"),
    (re.compile(r"source|reference|ref\.?|drawing|clause", re.I), "source_references"),
    (re.compile(r"return(ed)?\s*code|code|disposition|action\s*code", re.I), "returned_codes"),
    (re.compile(r"status|open\s*/\s*closed|open|closed", re.I), "status"),
]


def _normalize_status(raw: str) -> str:
    t = (raw or "").strip().lower()
    if not t:
        return ""
    if "closed" in t or t in {"c", "cl", "done", "resolved"}:
        return "CLOSED"
    if "open" in t or t in {"o", "op", "pending", "outstanding"}:
        return "OPEN"
    return t.upper()[:32]


def _map_headers(header_row: list[str]) -> dict[int, str]:
    mapping: dict[int, str] = {}
    for idx, cell in enumerate(header_row):
        cell_s = (cell or "").strip()
        if not cell_s:
            continue
        for pat, field in _HEADER_MAP:
            if pat.search(cell_s):
                mapping[idx] = field
                break
    return mapping


def _row_to_payload(
    mapping: dict[int, str],
    row: list[str],
    *,
    page: int,
    table_index: int,
    row_index: int,
) -> dict[str, Any] | None:
    data: dict[str, Any] = {
        "observation_number": "",
        "reviewer": "",
        "comments": "",
        "source_references": [],
        "returned_codes": [],
        "status": "",
        "raw_row": " | ".join((c or "").strip() for c in row),
        "source_pages": [page],
        "table_index": table_index,
        "row_index": row_index,
    }
    for idx, field in mapping.items():
        if idx >= len(row):
            continue
        val = (row[idx] or "").strip()
        if not val:
            continue
        if field == "source_references":
            data[field] = [p.strip() for p in re.split(r"[;,]", val) if p.strip()]
        elif field == "returned_codes":
            data[field] = [p.strip() for p in re.split(r"[;,/\s]+", val) if p.strip()]
        elif field == "status":
            data[field] = _normalize_status(val)
        else:
            data[field] = val

    # Require at least an observation number or non-empty comments.
    if not data["observation_number"] and not data["comments"]:
        return None
    if not data["observation_number"]:
        data["observation_number"] = f"row-{table_index}-{row_index}"
    return data


def extract_observation_records(
    *,
    pages_with_tables: list[tuple[int, list[list[list[str]]], str]],
) -> list[StructureRecord]:
    """
    pages_with_tables: list of (page_number, tables, page_text)
    tables: list of tables; each table is list of rows; each row is list of cells.
    """
    records: list[StructureRecord] = []
    seen_keys: set[str] = set()

    for page, tables, page_text in pages_with_tables:
        method = "TABLE"
        confidence = 0.85
        if not tables:
            # Fallback: try to parse pipe/tab lines from OCR text.
            tables = _tables_from_text(page_text)
            method = "OCR"
            confidence = 0.55

        for t_idx, table in enumerate(tables):
            if not table or len(table) < 2:
                continue
            mapping = _map_headers(table[0])
            if len(mapping) < 2:
                # try second row as header
                mapping = _map_headers(table[1]) if len(table) > 2 else mapping
                start = 2 if len(mapping) >= 2 else 1
            else:
                start = 1
            if len(mapping) < 2:
                continue
            for r_idx, row in enumerate(table[start:], start=start):
                payload = _row_to_payload(
                    mapping, row, page=page, table_index=t_idx, row_index=r_idx
                )
                if not payload:
                    continue
                key = str(payload["observation_number"])[:200]
                if key in seen_keys:
                    key = f"{key}-p{page}-t{t_idx}-r{r_idx}"
                seen_keys.add(key)
                payload["confidence"] = confidence
                payload["extraction_method"] = method
                records.append(
                    StructureRecord(
                        schema_id=SCHEMA_OBSERVATION_SHEET,
                        record_key=key,
                        payload=payload,
                        source_pages=[page],
                        extraction_method=method,
                        confidence=confidence,
                    )
                )
    return records


def _tables_from_text(text: str) -> list[list[list[str]]]:
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    rows: list[list[str]] = []
    for ln in lines:
        if "|" in ln:
            cells = [c.strip() for c in ln.split("|")]
        elif "\t" in ln:
            cells = [c.strip() for c in ln.split("\t")]
        else:
            continue
        if len(cells) >= 3:
            rows.append(cells)
    return [rows] if len(rows) >= 2 else []
