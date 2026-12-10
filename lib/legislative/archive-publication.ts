import type { SupabaseConfig } from "@/lib/content/config";
import type { ContentFetch } from "@/lib/content/supabase";
import { archiveDateYear, parseArchivePath } from "./archive-path";

/** Anonymous, live lookup only. A staff session must never authorize a public PDF. */
export async function readPublishedArchiveAttachment(
  path: string,
  config: SupabaseConfig,
  request: ContentFetch = fetch,
): Promise<boolean> {
  const parsed = parseArchivePath(path);
  if (!parsed) return false;
  const sessionDocument =
    parsed.collection === "minutes" || parsed.collection === "agenda";
  if (!sessionDocument) {
    // The database checks explicit reservations (including private drafts) and
    // number/year matches in one snapshot, returning no private row data.
    const response = await request(
      `${config.url}/rest/v1/rpc/is_published_numbered_archive_pdf`,
      {
        method: "POST",
        headers: {
          apikey: config.key,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_path: parsed.path }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok)
      throw new Error("Archive publication status is unavailable.");
    const published: unknown = await response.json();
    if (typeof published !== "boolean")
      throw new Error("Invalid archive publication response.");
    return published;
  }
  const params = new URLSearchParams({
    select:
      "id,archive_path,date,document_type,published,content_scope,deleted_at",
    // PostgREST's scalar eq filter treats embedded quotes as literal data.
    // URLSearchParams encodes this already-validated path; do not JSON-quote it.
    archive_path: `eq.${parsed.path}`,
    published: "eq.true",
    content_scope: "eq.legislative",
    document_type: `eq.${parsed.collection}`,
    deleted_at: "is.null",
    limit: "1",
  });
  params.append("date", `gte.${parsed.year}-01-01`);
  params.append("date", `lte.${parsed.year}-12-31`);
  const response = await request(
    `${config.url}/rest/v1/municipal_documents?${params}`,
    {
      headers: { apikey: config.key, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok)
    throw new Error("Archive publication status is unavailable.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length > 1)
    throw new Error("Invalid archive publication response.");
  if (!rows.length) return false;
  const row = rows[0];
  if (!row || typeof row !== "object")
    throw new Error("Invalid archive publication response.");
  return (
    typeof row.id === "string" &&
    row.id.length > 0 &&
    row.archive_path === parsed.path &&
    row.published === true &&
    row.content_scope === "legislative" &&
    row.document_type === parsed.collection &&
    row.deleted_at === null &&
    archiveDateYear(row.date) === parsed.year
  );
}
