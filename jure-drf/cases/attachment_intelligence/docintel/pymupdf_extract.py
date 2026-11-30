"""PyMuPDF digital text + table extraction (before OCR)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class PageExtract:
    page_number: int
    text: str
    tables: list[list[list[str]]] = field(default_factory=list)
    block_count: int = 0
    char_count: int = 0
    content_kind: str = "DIGITAL"  # DIGITAL | SCANNED | MIXED
    page_type: str = "TEXT"
    layout_meta: dict[str, Any] = field(default_factory=dict)


def extract_pdf_pages(path: str) -> list[PageExtract]:
    """
    Extract per-page text and tables with PyMuPDF.

    Falls back to empty list if pymupdf is unavailable (caller uses pypdf path).
    """
    try:
        import pymupdf as fitz
    except ImportError:
        try:
            import fitz  # type: ignore
        except ImportError:
            logger.warning("pymupdf not installed; skipping PyMuPDF extract")
            return []

    out: list[PageExtract] = []
    try:
        doc = fitz.open(path)
    except Exception:
        logger.exception("PyMuPDF failed to open %s", path)
        return []

    try:
        for i, page in enumerate(doc, start=1):
            try:
                text = page.get_text("text") or ""
            except Exception:
                text = ""
            tables: list[list[list[str]]] = []
            try:
                tabs = page.find_tables()
                for tab in tabs.tables if tabs else []:
                    try:
                        data = tab.extract()
                        if data:
                            tables.append(
                                [[(c or "").strip() for c in row] for row in data]
                            )
                    except Exception:
                        continue
            except Exception:
                pass

            blocks = 0
            try:
                blocks = len(page.get_text("blocks") or [])
            except Exception:
                blocks = 0

            char_count = len(text.strip())
            # Heuristic: very little native text ⇒ likely scanned/image page.
            if char_count < 40 and not tables:
                content_kind = "SCANNED"
            elif char_count < 40 and tables:
                content_kind = "MIXED"
            else:
                content_kind = "DIGITAL"

            page_type = _guess_page_type(text, tables, char_count)
            out.append(
                PageExtract(
                    page_number=i,
                    text=text,
                    tables=tables,
                    block_count=blocks,
                    char_count=char_count,
                    content_kind=content_kind,
                    page_type=page_type,
                    layout_meta={"blocks": blocks, "table_count": len(tables)},
                )
            )
    finally:
        doc.close()
    return out


def _guess_page_type(text: str, tables: list, char_count: int) -> str:
    if char_count < 15 and not tables:
        return "BLANK"
    lower = (text or "").lower()
    if tables and char_count < 800:
        return "TABLE"
    if tables and char_count >= 800:
        return "MIXED"
    if any(k in lower for k in ("observation", "ocs", "reviewer", "returned code")):
        return "FORM"
    if any(k in lower for k in ("drawing", "scale:", "legend")) and char_count < 400:
        return "DRAWING"
    if char_count < 200 and ("transmittal" in lower or "cover" in lower):
        return "COVER"
    return "TEXT"
