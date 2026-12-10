import { mkdirSync, writeFileSync } from "node:fs";

// Read only public fields using the publishable key. Never read a privileged key.
const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
if (
  new URL(url).hostname !== "vkdlklboooqfcxytzbaq.supabase.co" ||
  !key?.startsWith("sb_publishable_")
)
  throw new Error("Unexpected public configuration");
try {
  const rows = [];
  for (const table of ["ordinances", "resolutions"]) {
    const params = new URLSearchParams({
      select: "id,number,year,office_id,term_id,session_id,archive_path",
      content_scope: "eq.legislative",
      order: "year.asc,number.asc",
      limit: "1000",
    });
    const response = await fetch(`${url}/rest/v1/${table}?${params}`, {
      headers: { apikey: key, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Public read HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || data.length >= 1000)
      throw new Error("Unexpected public read shape or truncation");
    rows.push(...data.map((row) => ({ collection: table, ...row })));
  }
  const candidates = rows
    .filter(
      (row) =>
        /^[0-9]+-[1-9][0-9]{3}$/.test(row.number) &&
        row.number.slice(-4) === String(row.year),
    )
    .map((row) => ({ ...row, proposedNumber: row.number.slice(0, -5) }));
  const counts = {};
  for (const row of candidates) {
    const k = `${row.collection}/${row.year}`;
    counts[k] = (counts[k] || 0) + 1;
  }
  const collisions = candidates.flatMap((row) =>
    rows
      .filter(
        (other) =>
          other.collection === row.collection &&
          other.year === row.year &&
          other.id !== row.id &&
          other.number === row.proposedNumber,
      )
      .map((other) => ({
        collection: row.collection,
        year: row.year,
        number: row.proposedNumber,
        ids: [row.id, other.id],
      })),
  );
  const report = {
    fetchedAt: new Date().toISOString(),
    access: "anonymous published records only; no writes",
    totals: Object.fromEntries(
      ["ordinances", "resolutions"].map((t) => [
        t,
        rows.filter((r) => r.collection === t).length,
      ]),
    ),
    candidateCount: candidates.length,
    counts,
    collisions,
    candidates,
    unchanged: rows.filter(
      (row) =>
        !candidates.some(
          (candidate) =>
            candidate.collection === row.collection && candidate.id === row.id,
        ),
    ),
  };
  mkdirSync("outputs/document-number-cleanup-20261210", { recursive: true });
  writeFileSync(
    "outputs/document-number-cleanup-20261210/public-preflight.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      totals: report.totals,
      candidateCount: candidates.length,
      counts,
      collisions,
      unchanged: report.unchanged,
      sample: candidates
        .slice(0, 5)
        .map(({ collection, number, proposedNumber, year }) => ({
          collection,
          number,
          proposedNumber,
          year,
        })),
    }),
  );
} catch (error) {
  console.log(
    JSON.stringify({ error: error.message, code: error.cause?.code }),
  );
  process.exitCode = 1;
}
