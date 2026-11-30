# Phase 6.1 — Token-Efficient Document Intelligence

Structured extraction and structured-first retrieval for case attachments. **Off by default.**

## Flags

| Setting | Default | Purpose |
|---|---|---|
| `JURIA_DOCINTEL_ENABLED` | `False` | Classify + structure READY pages; structured-first retrieval |
| `JURIA_STRUCTURE_LLM_ENABLED` | `False` | Reserved; unused in 6.1 (deterministic only) |
| `JURIA_DOCINTEL_STRUCTURE_VERSION` | `6.1` | Structure payload version |
| `JURIA_DOCINTEL_EVIDENCE_QUOTE_CHARS` | `400` | Max page quote appended to structure evidence |
| `JURIA_DOCINTEL_STRUCTURE_HIT_LIMIT` | `6` | Max structure hits before page BM25 fill |

Enable in production only after the benchmark gate below.

## Pipeline

1. Existing OCR / page extract remains authoritative for `CaseAttachmentPage.extracted_text`.
2. When enabled, after pages are READY:
   - PyMuPDF enrich: `tables_json`, `page_type`, `content_kind`, `layout_meta`
   - Classify → `document_type` (`CONTRACT_GCOC` \| `RFI_LETTER` \| `FORMAL_INSTRUCTION` \| `TECHNICAL_REPORT` \| `OBSERVATION_SHEET` \| `UNKNOWN`)
   - Deterministic structurizers → `CaseAttachmentStructure` rows
3. Retrieval prefers structure hits; page BM25 is the unchanged fallback.

Schemas: `contract_gcoc.v1`, `rfi_letter.v1`, `formal_instruction.v1`, `technical_report.v1`, `observation_sheet.v1`.

## Backfill

```bash
poetry run python manage.py structure_case_attachment_pages --enable-once --limit 50
poetry run python manage.py structure_case_attachment_pages --intelligence-id 12 --force --enable-once
```

## Security

Structures inherit attachment → case → cabinet. Retrieval only via authorized `CASE_DOCUMENT` sources + `_attachment_in_cabinet`. Original `FileField` is never overwritten. Privacy Gateway egress unchanged.

## Out of scope (later)

- 6.2: handwriting HTR, visual verification UI
- 6.3: optional LLM structuring (`JURIA_STRUCTURE_LLM_ENABLED`) if deterministic gaps remain
