import "server-only";
import { connection } from "next/server";
import { readContentConfig } from "@/lib/content/config";
import { readMockCollection } from "@/lib/content/mock";
import { documentNumberForDisplay } from "@/lib/legislative/document-number";
import {
  emptySiteSearch,
  normalizeSiteSearch,
  readSiteSearch,
  SEARCH_PAGE_SIZE,
  type SearchRecord,
  type SiteSearchInput,
  type SiteSearchResult,
} from "./site-search";

export async function getSiteSearch(
  input: SiteSearchInput,
): Promise<SiteSearchResult> {
  const state = normalizeSiteSearch(input);
  if (!state.query) return emptySiteSearch();
  const config = readContentConfig(process.env);
  if (config.source === "supabase") {
    // Fresh on the next request, including content published through SQL Editor.
    await connection();
    return readSiteSearch(config.supabase, input);
  }
  // Mock content is an explicit local preview mode, never a database fallback.
  const all: SearchRecord[] = [
    ...readMockCollection("news").map((row) => ({
      id: row.slug,
      title: row.title,
      category: "News",
      href: `/news/${row.slug}`,
      description: row.excerpt,
    })),
    ...(["ordinances", "resolutions"] as const).flatMap((collection) =>
      readMockCollection(collection).map((row) => ({
        id: `${collection === "ordinances" ? "ord" : "res"}-${row.id}`,
        title: `${collection === "ordinances" ? "Ordinance" : "Resolution"} No. ${documentNumberForDisplay(row.number, row.year)}: ${row.title}`,
        category: collection === "ordinances" ? "Ordinance" : "Resolution",
        href: `/legislative/${collection}/${row.id}`,
        description: row.summary,
      })),
    ),
    ...readMockCollection("services").map((row) => ({
      id: row.id,
      title: row.name,
      category: "Municipal service",
      href: `/services/${row.id}`,
      description: row.description,
    })),
  ];
  const matching = all.filter((row) =>
    `${row.title} ${row.category} ${row.description}`
      .toLowerCase()
      .includes(state.query.toLowerCase()),
  );
  const total = matching.length;
  const page = Math.min(
    state.page,
    Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE)),
  );
  return {
    records: matching.slice(
      (page - 1) * SEARCH_PAGE_SIZE,
      page * SEARCH_PAGE_SIZE,
    ),
    query: state.query,
    total,
    page,
    pageSize: SEARCH_PAGE_SIZE,
  };
}
