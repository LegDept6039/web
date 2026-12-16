# Legislative coauthors

Apply the contents of [migration 043](../supabase/migrations/202612160043_document_second_coauthor.sql) once, after 042 and before deploying this application version. The migration was tested locally; it has not been applied to the hosted database by this change. No new environment variables are needed.

Ordinances and resolutions support one author and up to two optional coauthors. Select distinct Sangguniang Bayan members from the document's office and date-derived Legislative Term. The second coauthor requires the first. Changing the term or choosing Mass motion clears the individual selections; removing the first coauthor also clears the second.

The existing `co_author_id` remains the first slot. The new nullable `co_author_2_id` starts empty for every existing record. Migration 043 preserves existing content, IDs, authorship, publication, ordering, timestamps and attachment references. It extends the existing validation and reference protection functions without changing staff access policies. It does not import held records or backfill a second coauthor.

Both coauthors appear in staff and public document views, document tables and session records. Each receives one coauthorship credit in the selected-term dashboard. The Total row sums the officials shown for the selected document type; coauthorship totals count credits, so a document with two coauthors contributes two.

CSV templates and exports include optional `co_author_2_id`. Older CSV files remain valid. Use reference IDs for officials in the same office and term, keep all individual author fields blank for Mass motion, and use Edit to change existing documents.
