import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { readContentConfig } from "./config";
import { readMockCollection } from "./mock";
import { readSupabaseCollection, type ContentFilters } from "./supabase";
import type { Collection, Collections } from "./schema";
/** Presentation depends on these domain types, never on Supabase's row format. */
async function load<K extends Collection>(
  collection: K,
  filters: ContentFilters = {},
  limit?: number,
): Promise<Collections[K][]> {
  const config = readContentConfig(process.env);
  if (config.source === "mock") {
    const names: Record<string, string> = {
      office_id: "officeId",
      parent_department_id: "parentDepartmentId",
      barangay_id: "barangayId",
      category_id: "categoryId",
      content_scope: "contentScope",
      term_id: "termId",
      session_id: "sessionId",
      date_approved: "dateApproved",
    };
    const rows = readMockCollection(collection).filter((row) =>
      Object.entries(filters).every(([key, value]) => {
        const actual = (row as unknown as Record<string, unknown>)[
          names[key] || key
        ];
        return value === null ? actual == null : actual === value;
      }),
    );
    return limit === undefined ? rows : rows.slice(0, limit);
  }
  // Never fetch the database during a build. Published edits appear on the next request.
  await connection();
  return readSupabaseCollection(
    collection,
    config.supabase,
    fetch,
    filters,
    limit,
  );
}
// React compares cache arguments by identity. Canonical primitive filters let
// metadata and the page share a read even when each creates its own object.
// This cache lasts for one server render, so publishing stays visible on the
// next request, including content imported directly through SQL Editor.
const loadRequest = cache(
  (collection: Collection, filters: string, limit?: number) =>
    load(collection, JSON.parse(filters) as ContentFilters, limit),
);
export function getCollection<K extends Collection>(
  collection: K,
  filters: ContentFilters = {},
  limit?: number,
): Promise<Collections[K][]> {
  const key = JSON.stringify(
    Object.fromEntries(
      Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
  return loadRequest(collection, key, limit) as Promise<Collections[K][]>;
}
