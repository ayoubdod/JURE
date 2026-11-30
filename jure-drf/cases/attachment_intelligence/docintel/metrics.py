"""Lightweight metrics for docintel stages."""

from __future__ import annotations

import time
from contextlib import contextmanager
from typing import Iterator

from django.conf import settings


def docintel_enabled() -> bool:
    return bool(getattr(settings, "JURIA_DOCINTEL_ENABLED", False))


def structure_version() -> str:
    return str(getattr(settings, "JURIA_DOCINTEL_STRUCTURE_VERSION", "6.1")).strip() or "6.1"


@contextmanager
def timed_stage(
    *,
    stage: str,
    intelligence_id: int | None = None,
    attachment_id: int | None = None,
    cabinet_id: int | None = None,
    page_count: int | None = None,
    meta: dict | None = None,
) -> Iterator[dict]:
    """Record duration for a stage; never raises into the caller path."""
    bag: dict = {"success": True}
    t0 = time.perf_counter()
    try:
        yield bag
    except Exception:
        bag["success"] = False
        raise
    finally:
        try:
            from cases.models import DocumentIntelligenceMetric

            DocumentIntelligenceMetric.objects.create(
                cabinet_id=cabinet_id,
                attachment_id=attachment_id,
                intelligence_id=intelligence_id,
                stage=stage,
                duration_ms=int((time.perf_counter() - t0) * 1000),
                page_count=page_count,
                tokens_in=bag.get("tokens_in"),
                tokens_out=bag.get("tokens_out"),
                success=bool(bag.get("success", True)),
                meta=meta or {},
            )
        except Exception:
            pass
