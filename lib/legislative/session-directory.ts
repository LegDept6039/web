import type { SupabaseConfig } from "@/lib/content/config";
import type { ContentFetch } from "@/lib/content/supabase";
import { decodeRecord } from "@/lib/content/schema";
import { pageDetails } from "@/lib/admin/pagination";
import type { Session } from "@/types";
import { inTerm } from "./terms";

export type SessionSummary = Pick<
  Session,
  "id" | "name" | "number" | "type" | "date" | "description"
>;
export const SESSION_PAGE_SIZE = 12;

export function mockSessionPage(
  sessions: Session[],
  term: string,
  requested: unknown,
) {
  const rows = sessions
    .filter((session) => inTerm(session, term))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const pagination = pageDetails(rows.length, requested, SESSION_PAGE_SIZE);
  return {
    sessions: rows.slice(pagination.from, pagination.to + 1),
    pagination,
  };
}

/** Read only the selected page; a lower PostgREST row cap never skips records. */
export async function readSessionPage(
  term: string,
  requested: unknown,
  config: SupabaseConfig,
  request: ContentFetch = fetch,
) {
  if (term === "none")
    return { sessions: [], pagination: pageDetails(0, 1, SESSION_PAGE_SIZE) };
  let pagination = pageDetails(
    Number.MAX_SAFE_INTEGER,
    requested,
    SESSION_PAGE_SIZE,
  );
  let sessions: SessionSummary[] = [];
  for (let attempt = 0; attempt < SESSION_PAGE_SIZE + 2; attempt++) {
    const params = new URLSearchParams({
      select: "id,name,number,type,date,description",
      published: "eq.true",
      order: "date.desc,id.asc",
      limit: String(SESSION_PAGE_SIZE - sessions.length),
      offset: String(pagination.from + sessions.length),
    });
    if (term !== "all")
      params.set("term_id", term === "unassigned" ? "is.null" : `eq.${term}`);
    const response = await request(`${config.url}/rest/v1/sessions?${params}`, {
      headers: {
        apikey: config.key,
        Accept: "application/json",
        Prefer: "count=exact",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok && response.status !== 416)
      throw new Error(`Could not load sessions (HTTP ${response.status}).`);
    const count = response.headers.get("content-range")?.split("/")[1];
    if (!count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)))
      throw new Error("Sessions did not return an accurate result count.");
    const next = pageDetails(Number(count), requested, SESSION_PAGE_SIZE);
    if (pagination.from !== next.from) {
      pagination = next;
      sessions = [];
      continue;
    }
    pagination = next;
    if (response.status === 416 && pagination.total !== 0)
      throw new Error("Invalid sessions page.");
    const rows: unknown = response.status === 416 ? [] : await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid sessions response.");
    sessions.push(
      ...rows.map((row) => {
        const session = decodeRecord("sessions", {
          agenda: [],
          image: "/images/department-placeholder.svg",
          is_sample: false,
          ...(row as Record<string, unknown>),
        });
        return {
          id: session.id,
          name: session.name,
          number: session.number,
          type: session.type,
          date: session.date,
          description: session.description,
        };
      }),
    );
    if (
      sessions.length >=
      pagination.end - pagination.start + (pagination.total ? 1 : 0)
    )
      return { sessions, pagination };
    if (!rows.length) throw new Error("Incomplete sessions page.");
  }
  throw new Error("Unable to finish loading the sessions page.");
}
