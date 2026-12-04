import type { SupabaseConfig } from "@/lib/content/config";
import type { ContentFetch } from "@/lib/content/supabase";
import { parseArchivePath } from "./archive-path";

/** Anonymous, live lookup only. A staff session must never authorize a public PDF. */
export async function readPublishedArchiveAttachment(
  path: string,
  config: SupabaseConfig,
  request: ContentFetch = fetch,
): Promise<boolean> {
  const parsed = parseArchivePath(path);
  if (!parsed) return false;
  const params = new URLSearchParams({
    select: "id,archive_path,year,published,content_scope",
    // PostgREST's scalar eq filter treats embedded quotes as literal data.
    // URLSearchParams encodes this already-validated path; do not JSON-quote it.
    archive_path: `eq.${parsed.path}`,
    year: `eq.${parsed.year}`,
    published: "eq.true",
    content_scope: "eq.legislative",
    limit: "1",
  });
  const response = await request(
    `${config.url}/rest/v1/${parsed.collection}?${params}`,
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
    row.year === parsed.year &&
    row.published === true &&
    row.content_scope === "legislative"
  );
}
