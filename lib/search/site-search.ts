import type { SupabaseConfig } from "@/lib/content/config";
import type { ContentFetch } from "@/lib/content/supabase";

export interface SearchRecord {
  id: string;
  title: string;
  category: string;
  href: string;
  description: string;
}
export interface SiteSearchInput {
  q?: string;
  page?: string;
}
export interface SiteSearchResult {
  records: SearchRecord[];
  query: string;
  page: number;
  pageSize: 25;
  total: number;
}
export const SEARCH_PAGE_SIZE = 25;
export function normalizeSiteSearch(input: SiteSearchInput) {
  const rawQuery = typeof input.q === "string" ? input.q : "";
  const rawPage = typeof input.page === "string" ? input.page : "";
  const requested = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  return {
    query: rawQuery
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, 200),
    page:
      Number.isSafeInteger(requested) &&
      requested > 0 &&
      requested <= Math.floor(Number.MAX_SAFE_INTEGER / SEARCH_PAGE_SIZE)
        ? requested
        : 1,
  };
}
export function siteSearchHref(input: SiteSearchInput) {
  const state = normalizeSiteSearch(input);
  if (!state.query) return "/search";
  const params = new URLSearchParams({ q: state.query });
  if (state.page > 1) params.set("page", String(state.page));
  return `/search?${params}`;
}
export function emptySiteSearch(): SiteSearchResult {
  return {
    records: [],
    query: "",
    page: 1,
    pageSize: SEARCH_PAGE_SIZE,
    total: 0,
  };
}
function decodeSearchRecord(row: unknown): SearchRecord {
  if (!row || typeof row !== "object")
    throw new Error("Invalid municipal search result.");
  const record = row as Record<string, unknown>;
  const fields = ["id", "title", "category", "href", "description"] as const;
  if (
    fields.some((key) => typeof record[key] !== "string") ||
    !String(record.href).startsWith("/") ||
    String(record.href).startsWith("//")
  )
    throw new Error("Invalid municipal search result.");
  return Object.fromEntries(
    fields.map((key) => [key, record[key]]),
  ) as unknown as SearchRecord;
}

/** Search only displayed text, before paging; bodies and attachment paths stay in the database. */
export async function readSiteSearch(
  config: SupabaseConfig,
  input: SiteSearchInput,
  request: ContentFetch = fetch,
): Promise<SiteSearchResult> {
  const state = normalizeSiteSearch(input);
  if (!state.query) return emptySiteSearch();
  // imatch accepts a literal escaped regular expression. Unlike LIKE, % and _
  // are ordinary characters and cannot broaden a visitor's search.
  const pattern = state.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  async function rowsAt(offset: number, limit: number) {
    const params = new URLSearchParams({
      select: "id,title,category,href,description",
      search_text: `imatch.${pattern}`,
      order:
        "source_group.asc,source_date.desc.nullslast,sort_order.asc,source_key.asc",
      limit: String(limit),
      offset: String(offset),
    });
    let response: Response;
    try {
      response = await request(
        `${config.url}/rest/v1/portal_search_records?${params}`,
        {
          headers: {
            apikey: config.key,
            Accept: "application/json",
            Prefer: "count=exact",
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new Error("Could not reach municipal search.");
    }
    if (!response.ok && response.status !== 416) {
      if (response.status === 404)
        throw new Error(
          "Municipal search requires database migration 049. Apply its contents in Supabase SQL Editor.",
        );
      throw new Error(
        `Could not load municipal search (HTTP ${response.status}).`,
      );
    }
    const totalPart = response.headers.get("content-range")?.split("/")[1];
    if (
      !totalPart ||
      !/^\d+$/.test(totalPart) ||
      !Number.isSafeInteger(Number(totalPart))
    )
      throw new Error(
        "Municipal search did not return an accurate result count.",
      );
    const total = Number(totalPart);
    if (response.status === 416)
      return { records: [] as SearchRecord[], total };
    const data: unknown = await response.json();
    if (!Array.isArray(data) || data.length > limit)
      throw new Error("Invalid municipal search response.");
    return { records: data.map(decodeSearchRecord), total };
  }
  let page = state.page;
  let offset = (page - 1) * SEARCH_PAGE_SIZE;
  let loaded = await rowsAt(offset, SEARCH_PAGE_SIZE);
  const total = loaded.total;
  const pageCount = Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE));
  if (page > pageCount) {
    page = pageCount;
    offset = (page - 1) * SEARCH_PAGE_SIZE;
    loaded = total
      ? await rowsAt(offset, SEARCH_PAGE_SIZE)
      : { records: [], total };
  }
  const records = loaded.records;
  const expected = Math.min(SEARCH_PAGE_SIZE, Math.max(0, total - offset));
  // Respect a PostgREST server row cap without skipping matching records.
  while (records.length < expected) {
    if (!loaded.records.length)
      throw new Error("Incomplete municipal search response.");
    loaded = await rowsAt(offset + records.length, expected - records.length);
    records.push(...loaded.records);
  }
  return {
    records,
    query: state.query,
    page,
    pageSize: SEARCH_PAGE_SIZE,
    total,
  };
}
