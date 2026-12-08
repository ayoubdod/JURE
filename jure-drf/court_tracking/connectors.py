"""Replaceable court connectors.

The only production connector records that a lawyer must verify the case on
Mahakim. It does not open a network connection.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ConnectorResult:
    status: str
    message: str
    error_category: str = "NONE"
    normalized: dict | None = None
    source_reference: str = ""
    http_status: int | None = None


class CourtConnector:
    provider = ""

    def fetch(self, tracking) -> ConnectorResult:
        raise NotImplementedError


class ManualMahakimConnector(CourtConnector):
    """Mahakim has no authorized retrieval channel for this product."""

    provider = "MAHAKIM"

    def fetch(self, tracking) -> ConnectorResult:
        number = (getattr(tracking, "external_case_number", "") or "").strip()
        if not number or not getattr(tracking, "is_enabled", True):
            return ConnectorResult(
                status="NOT_CONFIGURED",
                error_category="NOT_CONFIGURED",
                message=(
                    "Tracking is not configured. This does not mean the court file is unchanged."
                ),
            )
        return ConnectorResult(
            status="MANUAL_REQUIRED",
            error_category="MANUAL_REQUIRED",
            source_reference="mahakim.ma/suivi/dossier-suivi",
            message=(
                "Mahakim cannot be retrieved automatically. Open the case on Mahakim and "
                "record what you verified. This result does not mean the court file is unchanged."
            ),
        )


def get_connector(provider: str) -> CourtConnector:
    if provider == ManualMahakimConnector.provider:
        return ManualMahakimConnector()
    raise LookupError(f"No connector for provider {provider}")
