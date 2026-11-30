"""
Backfill Phase 6.1 classification + deterministic structures for READY pages.

Usage:
  python manage.py structure_case_attachment_pages
  python manage.py structure_case_attachment_pages --intelligence-id 12 --force
  python manage.py structure_case_attachment_pages --cabinet-id 1 --limit 50
"""

from __future__ import annotations

from contextlib import nullcontext

from django.core.management.base import BaseCommand
from django.test.utils import override_settings

from cases.attachment_intelligence.docintel import run_docintel_with_materialized_pdf
from cases.attachment_intelligence.docintel.metrics import docintel_enabled
from cases.models import CaseAttachmentIntelligence


class Command(BaseCommand):
    help = "Classify and structure READY case attachment pages (Phase 6.1)."

    def add_arguments(self, parser):
        parser.add_argument("--intelligence-id", type=int, default=None)
        parser.add_argument("--cabinet-id", type=int, default=None)
        parser.add_argument("--limit", type=int, default=100)
        parser.add_argument(
            "--force",
            action="store_true",
            help="Re-structure even when structure_status=READY.",
        )
        parser.add_argument(
            "--enable-once",
            action="store_true",
            help="Run even if JURIA_DOCINTEL_ENABLED is False (does not change settings).",
        )

    def handle(self, *args, **options):
        if not docintel_enabled() and not options["enable_once"]:
            self.stderr.write(
                "JURIA_DOCINTEL_ENABLED is False. Pass --enable-once to force a backfill run, "
                "or enable the flag after benchmarks."
            )
            return

        qs = CaseAttachmentIntelligence.objects.filter(
            extraction_status=CaseAttachmentIntelligence.ExtractionStatus.READY,
        ).select_related("attachment", "attachment__case")

        if options["intelligence_id"]:
            qs = qs.filter(pk=options["intelligence_id"])
        if options["cabinet_id"]:
            qs = qs.filter(attachment__case__cabinet_id=options["cabinet_id"])
        if not options["force"]:
            qs = qs.exclude(
                structure_status=CaseAttachmentIntelligence.StructureStatus.READY,
            )

        limit = max(1, int(options["limit"]))
        rows = list(qs.order_by("id")[:limit])
        if not rows:
            self.stdout.write("No matching intelligence rows.")
            return

        ctx = (
            override_settings(JURIA_DOCINTEL_ENABLED=True)
            if options["enable_once"] and not docintel_enabled()
            else nullcontext()
        )
        ok = 0
        with ctx:
            for row in rows:
                out = run_docintel_with_materialized_pdf(row.pk, force=bool(options["force"]))
                out.refresh_from_db()
                self.stdout.write(
                    f"id={out.pk} type={out.document_type} "
                    f"structure={out.structure_status} records={out.structures.count()}"
                )
                if out.structure_status == CaseAttachmentIntelligence.StructureStatus.READY:
                    ok += 1
        self.stdout.write(self.style.SUCCESS(f"Structured {ok}/{len(rows)}."))
