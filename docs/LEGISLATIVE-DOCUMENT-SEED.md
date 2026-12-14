# Approved Legislative document seed

Status: **applied and verified on November 26, 2026**. The user confirmed SQL Editor completed successfully. Read-only hosted checks verified 69 new ordinances and 141 new resolutions; all 210 are publicly visible.

The user approved importing the 210 records with resolved references and one existing session on each document date:

| Collection | Documents |
| --- | ---: |
| Ordinances | 69 |
| Resolutions | 141 |
| Total | 210 |

These records cover 212 Excel source rows: two pairs of exact duplicates are consolidated into one document per pair. The remaining **446 source rows are held**, including Excel rows **501 and 537**, which have multiple co-authors. The seed does not import held records or choose between unresolved conflicts.

Hosted totals are now 74 ordinances and 142 resolutions, including the six preexisting documents. All imported author/co-author, committee, session, term and office references match. The preexisting 15 terms, 162 officials, 375 committees, 26 sessions, five ordinances and one resolution are unchanged. No held-only document identity was added. See [`hosted-verification.json`](../outputs/legislative-seed-review-20261126/hosted-verification.json).

The workbook does not supply full document bodies or PDFs. As expressly approved, each imported document uses its **title as the temporary body/summary**, with no PDF attachment. Original title text and line breaks are retained; the workbook's BODY formula labels are not treated as full document text.

## Number-only correction prepared December 10

The operator chose to correct the existing numbers in place rather than delete and reimport documents. The year already has its own column. The proposed maintenance strips only a terminal matching year from a wholly numeric Legislative document number: `001-2026` becomes `001`, retaining its digit string exactly. It also handles matching 2025 suffixes. Already clean numbers, mismatching years, Executive content and special references such as `AO #2-2026` are excluded.

The operator separately approved padding exactly four existing ordinance numbers to three digits. Their current public archive bindings are all null. The script matches these exact IDs, old numbers and years, rather than padding every short number:

| Ordinance ID | Year | Before | After | New automatic PDF destination |
| --- | ---: | --- | --- | --- |
| `coastal-protection` | 2025 | `12-2025` | `012` | `Ordinance/2025/ON0122025.pdf` |
| `water-safety` | 2026 | `01-2026` | `001` | `Ordinance/2026/ON0012026.pdf` |
| `solid-waste` | 2026 | `02-2026` | `002` | `Ordinance/2026/ON0022026.pdf` |
| `local-enterprise` | 2026 | `03-2026` | `003` | `Ordinance/2026/ON0032026.pdf` |

An anonymous read-only hosted audit on December 10 found 74 public ordinances and 142 public resolutions. Of these, 212 match the correction: 1 ordinance from 2025, 71 ordinances from 2026, 6 resolutions from 2025 and 134 resolutions from 2026. No exact clean-number conflict was visible among those public records. Drafts are not visible in that audit; the SQL maintenance checks them too. See [public preflight](../outputs/document-number-cleanup-20261210/public-preflight.json). The audit made no database changes.

The [reviewed proposal](../outputs/document-number-cleanup-20261210/reviewed-proposal.json) derives the final 212 proposed changes from that same public snapshot, including the four subsequently approved padding changes. No public final-number conflict was found after padding either. The SQL rehearsal still checks the current full database, including drafts, before any lasting correction.

Open [the number maintenance SQL](../supabase/maintenance/20261210_normalize_numbered_document_numbers.sql) and run its complete contents as the SQL Editor owner. It defaults to a final **ROLLBACK**: it tests the correction, returns grouped counts plus an ID/old/new mapping, and leaves content and audit rows unchanged. This is a transaction rehearsal, not a read-only SELECT; audit identity sequences may advance and leave unused IDs after rollback. Review and export that mapping before applying. The apply run changes only the final statement to **COMMIT**. Do not run selected fragments. Any collision, unexpected trigger, preservation failure or scope above 250 candidates aborts the entire transaction.

The transaction locks the two document tables, temporarily pauses only the six reviewed authoring/timestamp/order-maintenance triggers on each table, retains audit and deferred position checks, restores and verifies every trigger, and asserts that only the target `number` values differ across complete table snapshots. IDs, public URLs, title/body, authorship, session/term links, ownership, publication/order, timestamps, legacy PDF URLs and archive paths stay unchanged. It is compatible before or after migration 042; it does not install or replace that migration. Suffix-only corrections keep the same canonical NAS path. The four approved padding changes intentionally select the new `ON` filenames above; an unexpected existing archive binding or changed padding target aborts for review.

After applying the correction, keep the November 26 seed as a historical artifact. **Do not rerun that seed or reimport the unchanged old spreadsheet over the corrected records.** Its original identity checks compare the year-suffixed number; it could treat a corrected number as a new document. Future source files should put only the document number in `number` and keep the year in its separate field.

Local validation passes nine PGlite tests against the actual migration lineage through 042: default rollback, number-only commit with full-table preservation/audit checks and idempotence, compatibility without 042, the four exact padding changes and their new NAS identities, exact/suffixed/prefixed canonical draft conflicts using final proposed numbers, changed/missing/explicitly bound padding targets, candidate-count limit, unknown/disabled triggers, and late audit/deferred-check rollback. Focused ESLint passes. See [cleanup verification](../outputs/document-number-cleanup-20261210/verification.json). These tests are separate from the anonymous hosted preflight and subsequent operator application.

The operator then supplied the hosted default-ROLLBACK preview mapping on December 10. All 212 rows match the reviewed proposal exactly: 72 ordinances and 140 resolutions, including the four approved padding changes and 208 suffix-only changes. Every row reports the preservation PASS result, all final numbers have three digits, and there are no duplicate record IDs or final collection/number/year combinations. Resolution 221's existing archive path is retained. The [exported mapping](../outputs/document-number-cleanup-20261210/hosted-preview-mapping.csv) is saved for recovery; see [preview review](../outputs/document-number-cleanup-20261210/hosted-preview-review.json).

The operator reran the complete script with final COMMIT and supplied its [result table](../outputs/document-number-cleanup-20261210/hosted-apply-result.csv). Independent fresh anonymous GETs then confirmed all 212 corrected numbers are persisted, the four excluded records are unchanged, totals remain 74 ordinances/142 resolutions, and year, office, term, session and archive references match the earlier snapshot. No matching numeric year-suffix candidates remain. The result table also reports that the complete SQL row-preservation assertions passed. See [saved-state verification](../outputs/document-number-cleanup-20261210/hosted-saved-state.json) and [apply-result review](../outputs/document-number-cleanup-20261210/hosted-apply-result-review.json). The assistant performed read-only hosted checks, not the correction writes.

## Apply the seed

1. Confirm migration **037**, `202611260037_document_mass_motion.sql`, has been applied. The user has confirmed it finished successfully.
2. Open [`20261126_legislative_documents_ready.sql`](../supabase/imports/20261126_legislative_documents_ready.sql).
3. Run the file's **complete contents** in Supabase SQL Editor. The file is one transaction; do not execute selected fragments.
4. Check the two result rows. On the first successful import, expect:

   | collection | approved_documents | inserted_documents | reused_documents |
   | --- | ---: | ---: | ---: |
   | ordinances | 69 | 69 | 0 |
   | resolutions | 141 | 141 | 0 |

An exact rerun reports zero inserted records and 69/141 reused records. If an exact matching record was already present before the first run, its reused count may be higher and its inserted count lower; their sum must remain 69 or 141 respectively.

SQL Editor stored Windows CRLF line endings in the imported titles and summaries. All other characters and line-break positions match the source, and each saved summary exactly equals its saved title. The importer compares titles exactly on reruns, so using a different newline encoding will abort as a content conflict without changing records.

The seed resolves the existing 2025–2028 term, Legislative office, term-specific SB authors/co-authors and committees, and existing sessions by document date. The explicit Julius Erwin T. Alpas name variant reuses the registered Julius Erwin Alpas identity. It creates no officials, sessions, terms, committees, staff assignments, or files.

Existing document IDs, content, authorship, links, publication, order, timestamps and referenced records remain unchanged. New published records are appended. Any missing or ambiguous reference, conflicting number/year, unexpected guard state, or preservation-check failure aborts the entire transaction. Do not work around an error by disabling additional triggers or deleting an existing record; review the reported conflict first. An exact rerun skips matching records without rewriting them or adding audit entries.

## Review and verification

- [`20261126_legislative_documents_ready_manifest.json`](../supabase/imports/20261126_legislative_documents_ready_manifest.json) records the selected source rows and held records.
- [`seed-review.md`](../outputs/legislative-seed-review-20261126/seed-review.md) explains the source audit and exclusions.
- [`legislative-documents-seed.spec.ts`](../tests/data/legislative-documents-seed.spec.ts) passed **8 local SQL tests** against the actual migration 001–037 lineage, covering counts, references, preserved data/access, rerun idempotence, conflict rejection, and rollback after writes to both collections.

Run the focused checks with:

```powershell
npx.cmd playwright test --config playwright.data.config.ts tests/data/legislative-documents-seed.spec.ts
```

The local tests and hosted checks are separate: the eight tests exercise SQL behavior, while the November 26 read-only checks confirm the actual imported records, preserved references and public visibility.
