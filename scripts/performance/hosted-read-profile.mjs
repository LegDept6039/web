// Read-only public API measurements. Never uses the service-role key.
import { mkdirSync, writeFileSync } from "node:fs";
const endpoint = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!endpoint || !key)
  throw new Error("Public Supabase configuration is missing.");
const query = new URL("/rest/v1/resolutions", endpoint);
query.search = new URLSearchParams({
  select: "id,title,number,date_approved,year",
  published: "eq.true",
  content_scope: "eq.legislative",
  order: "date_approved.desc,id.asc",
  limit: "25",
});
const output = {
  measuredAt: new Date().toISOString(),
  kind: "read-only hosted public API snapshot, not deployed before/after",
  reads: [],
};
for (const plan of [false, true]) {
  const started = performance.now();
  try {
    const response = await fetch(query, {
      headers: {
        apikey: key,
        Accept: plan ? "application/vnd.pgrst.plan+json" : "application/json",
        Prefer: "count=exact",
      },
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.text();
    const entry = {
      planRequested: plan,
      status: response.status,
      responseMs: +(performance.now() - started).toFixed(2),
      bodyBytes: Buffer.byteLength(body),
      contentRange: response.headers.get("content-range"),
    };
    if (plan) {
      try {
        const value = JSON.parse(body);
        entry.plan = response.ok
          ? value
          : { code: value.code, message: value.message };
      } catch {
        entry.plan = "No JSON plan returned";
      }
    }
    output.reads.push(entry);
  } catch (error) {
    output.reads.push({
      planRequested: plan,
      elapsedMs: +(performance.now() - started).toFixed(2),
      error: error.code || error.cause?.code || error.name,
    });
  }
}
mkdirSync("outputs/performance-audit-20261229", { recursive: true });
writeFileSync(
  "outputs/performance-audit-20261229/hosted-read-profile.json",
  JSON.stringify(output, null, 2),
);
console.log(JSON.stringify(output, null, 2));
