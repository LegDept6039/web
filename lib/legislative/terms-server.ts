import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readContentConfig } from "@/lib/content/config";
import { type LegislativeTerm, selectedTerm } from "./terms";
async function loadTerms(client?: SupabaseClient): Promise<LegislativeTerm[]> {
  await connection();
  const result: LegislativeTerm[] = [];
  if (client) {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await client
        .from("legislative_terms")
        .select("id,name,start_date,end_date,updated_at")
        .order("start_date", { ascending: false })
        .range(offset, offset + 499);
      if (error)
        throw new Error(
          "Unable to load Legislative Terms. Apply migration 019.",
        );
      result.push(...(data || []));
      if (!data || data.length < 500) return result;
    }
  }
  const config = readContentConfig(process.env);
  if (config.source === "mock") return [];
  for (let offset = 0; ; offset += 500) {
    const response = await fetch(
      `${config.supabase.url}/rest/v1/legislative_terms?select=id,name,start_date,end_date&order=start_date.desc&limit=500&offset=${offset}`,
      {
        headers: { apikey: config.supabase.key },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok)
      throw new Error("Unable to load Legislative Terms. Apply migration 019.");
    const rows = (await response.json()) as LegislativeTerm[];
    result.push(...rows);
    if (rows.length < 500) return result;
  }
}
const publicTermsForRequest = cache(() => loadTerms());
/** Authenticated/action reads stay fresh; only public render reads deduplicate. */
export function getTerms(client?: SupabaseClient) {
  return client ? loadTerms(client) : publicTermsForRequest();
}
export async function publicTerm(
  requested?: string,
  { allowAll = false }: { allowAll?: boolean } = {},
) {
  const terms = await getTerms();
  return {
    terms,
    selected:
      allowAll && (!requested || requested === "all")
        ? "all"
        : selectedTerm(terms, requested),
  };
}
