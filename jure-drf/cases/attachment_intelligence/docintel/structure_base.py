"""Shared helpers for deterministic structurizers."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import Any


@dataclass
class StructureRecord:
    schema_id: str
    record_key: str
    payload: dict[str, Any]
    source_pages: list[int] = field(default_factory=list)
    extraction_method: str = "RULE"
    confidence: float = 0.7


def payload_hash(payload: dict) -> str:
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compact_pages_text(pages: list[tuple[int, str]], *, max_chars: int = 50_000) -> str:
    parts: list[str] = []
    used = 0
    for n, text in pages:
        chunk = f"\n----- PAGE {n} -----\n{text or ''}"
        if used + len(chunk) > max_chars:
            parts.append(chunk[: max(0, max_chars - used)])
            break
        parts.append(chunk)
        used += len(chunk)
    return "".join(parts)


_DATE_RE = re.compile(
    r"\b(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|"
    r"October|November|December)\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\b",
    re.I,
)
_REF_RE = re.compile(
    r"\b([A-Z]{1,6}\d{0,4}[-/][A-Z0-9][-A-Z0-9/]{4,})\b"
)
_CLAUSE_RE = re.compile(
    r"(?im)^\s*((?:\d+\.)+\d*|[A-Z]?\d+(?:\.\d+){0,3})\s+([A-Z][^\n]{3,120})$"
)


def find_dates(text: str) -> list[str]:
    return [m.group(1) for m in _DATE_RE.finditer(text or "")]


def find_refs(text: str) -> list[str]:
    return list(dict.fromkeys(m.group(1) for m in _REF_RE.finditer(text or "")))
