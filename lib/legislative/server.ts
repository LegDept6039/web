import { getTerms } from "./terms-server";
import { getCommitteeMasters } from "./committee-master";
import { philippineDate } from "./terms";
import "server-only";
import type { OfficeContext } from "@/lib/offices/server";
import { allowed } from "@/lib/offices/server";
import type { LegislativeOptions } from "./config";
import type { Collection } from "@/lib/content/schema";
export async function legislativeOptions(
  context: OfficeContext,
  office?: string,
  includeMasters = false,
  forCollection?: Collection,
): Promise<LegislativeOptions> {
  const id =
    office ||
    context.offices.find(
      (o) =>
        o.active &&
        o.department === "legislative" &&
        allowed(context, o.id, "read"),
    )?.id;
  if (!id || !allowed(context, id, "read"))
    throw new Error("No Legislative office access.");
  const tables =
    forCollection === "officials" || forCollection === "sessions"
      ? []
      : forCollection === "committees"
        ? ["officials"]
        : ["officials", "committees", "sessions"];
  const [results, terms, masters] = await Promise.all([
    Promise.all(
      tables.map(async (table) => {
        const data: Record<string, unknown>[] = [];
        for (let offset = 0; ;) {
          const result = await context.client
            .from(table)
            .select(
              table === "officials"
                ? "id,name,term_id,legislative_role"
                : table === "sessions"
                  ? "id,name,number,date,term_id"
                  : "id,name,term_id",
              { count: "exact" },
            )
            .eq("content_scope", "legislative")
            .eq("office_id", id)
            .order(table === "sessions" ? "date" : "id", {
              ascending: table !== "sessions",
            })
            .order("id")
            .range(offset, offset + 499)
            .overrideTypes<Record<string, unknown>[], { merge: false }>();
          if (result.error)
            throw new Error("Unable to load Legislative selections.");
          data.push(...(result.data || []));
          if (!result.data?.length || data.length >= (result.count ?? Infinity))
            break;
          offset += result.data.length;
        }
        return { data };
      }),
    ),
    getTerms(context.client),
    includeMasters ? getCommitteeMasters(context.client) : undefined,
  ]);
  const selections = Object.fromEntries(
    tables.map((key, i) => [
      key,
      (results[i].data || []).map((r) => ({
        id: String(r.id),
        termId: r.term_id ? String(r.term_id) : undefined,
        legislativeRole: r.legislative_role
          ? String(r.legislative_role)
          : undefined,
        date: r.date ? String(r.date) : undefined,
        name: String(r.name || r.number || r.id),
      })),
    ]),
  ) as Partial<LegislativeOptions>;
  return {
    officials: [],
    committees: [],
    sessions: [],
    ...selections,
    masters,
    terms,
    today: philippineDate(),
  };
}
