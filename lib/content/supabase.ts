import {
  decodeRecord,
  definitions,
  type Collection,
  type Collections,
} from "./schema";
import type { SupabaseConfig } from "./config";
export type ContentFilters = Partial<
  Record<
    | "slug"
    | "id"
    | "office_id"
    | "barangay_id"
    | "branch"
    | "content_scope"
    | "role"
    | "session_id"
    | "date_approved"
    | "document_type"
    | "category_id",
    string
  >
> & { parent_department_id?: string | null; term_id?: string | null };
export type ContentFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;
/** Reads the Supabase PostgREST API; no SDK, database connection, or write credentials. */
export async function readSupabaseCollection<K extends Collection>(
  collection: K,
  config: SupabaseConfig,
  request: ContentFetch = fetch,
  filters: ContentFilters = {},
  limit?: number,
): Promise<Collections[K][]> {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new Error("Invalid content limit.");
  const definition = definitions[collection];
  const dateColumn = ["ordinances", "resolutions"].includes(collection)
    ? "date_approved"
    : collection === "sessions" ||
        (collection === "documents" && filters.content_scope === "legislative")
      ? "date"
      : undefined;
  const results: Collections[K][] = [];
  let total: number | undefined;
  const columns = Object.values(definition.fields)
    .map((f) => f.column)
    .join(",");
  for (let page = 0; page < 200; page++) {
    const params = new URLSearchParams({
      select:
        columns +
        (["news", "programs"].includes(collection)
          ? ",source,rich_body"
          : collection === "services"
            ? ",rich_body,form_path"
            : "") +
        (["ordinances", "resolutions"].includes(collection)
          ? ",author_record:officials!author_id(name),co_author_record:officials!co_author_id(name),co_author_2_record:officials!co_author_2_id(name),committee_record:committees!committee_id(name),session_record:sessions!session_id(name,number)"
          : "") +
        (collection === "committees"
          ? ",chair_record:officials!chair_id(name)"
          : ""),
      published: "eq.true",
      order: `${dateColumn ? `${dateColumn}.desc` : "sort_order.asc"},${definition.key}.asc`,
      limit: String(
        Math.min(500, limit === undefined ? 500 : limit - results.length),
      ),
      offset: String(results.length),
    });
    if (collection === "officials" && filters.branch === "legislative")
      params.set("legislative_role", "not.is.null");
    if (["documentCategories", "documents"].includes(collection))
      params.set("deleted_at", "is.null");
    if (collection === "departments") {
      params.set("active", "eq.true");
      params.set("archived_at", "is.null");
      params.set("department", "eq.executive");
    }
    for (const [key, value] of Object.entries(filters))
      params.set(key, value === null ? "is.null" : `eq.${value}`);
    let response: Response;
    try {
      response = await request(
        `${config.url}/rest/v1/${["news", "programs"].includes(collection) ? `published_${collection}` : definition.table}?${params}`,
        {
          headers: {
            apikey: config.key,
            Accept: "application/json",
            // Only an unbounded collection needs a completion count, once.
            ...(limit === undefined && total === undefined
              ? { Prefer: "count=exact" }
              : {}),
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new Error(
        `Could not reach the content database for ${collection}. Check connectivity and Supabase configuration.`,
      );
    }
    if (!response.ok)
      throw new Error(
        `Could not load ${collection} (HTTP ${response.status}). Check the schema, publishable key, and read policies.`,
      );
    const rows: unknown = await response.json();
    if (!Array.isArray(rows))
      throw new Error(`Invalid database response for ${collection}.`);
    const range = response.headers.get("content-range");
    const totalPart = range?.split("/")[1];
    if (totalPart && /^\d+$/.test(totalPart)) total = Number(totalPart);
    if (rows.length === 0) {
      if (total !== undefined && results.length < total)
        throw new Error(`Incomplete database response for ${collection}.`);
      return results;
    }
    results.push(...rows.map((row) => decodeRecord(collection, row)));
    if (limit !== undefined && results.length >= limit)
      return results.slice(0, limit);
    if (total !== undefined && results.length >= total) return results;
    // Continue even if the server's configured row limit is below our requested page size.
  }
  throw new Error(
    `Too many ${collection} records for this directory. Add server-side pagination before expanding this dataset.`,
  );
}
