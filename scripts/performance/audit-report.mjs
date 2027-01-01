import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const directory = path.resolve("outputs/performance-audit-20261229");
const read = async (name) =>
  JSON.parse(await readFile(path.join(directory, name), "utf8"));
const before = await read("baseline.json"),
  after = await read("after.json");
const click = await read("after-cms-click.json");
if (click.result !== "PASS" || click.buildId !== after.methodology.buildId)
  throw new Error(
    "The matching after-build CMS Edit click check has not passed.",
  );
for (const phase of [before, after])
  if (
    phase.runs.length !== 24 * phase.methodology.trials ||
    phase.runs.some(
      (run) => run.status !== 200 || run.error || run.errors.length,
    )
  )
    throw new Error(
      `The ${phase.phase} phase contains incomplete or failed navigations.`,
    );
const median = (values) => {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  return list.length ? list[Math.floor(list.length / 2)] : null;
};
const range = (values) => {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  return list.length
    ? { median: median(list), min: list[0], max: list.at(-1) }
    : null;
};
const round = (n) =>
  n === null ? "unavailable" : Math.round(n).toLocaleString("en-US");
const names = [...new Set(before.runs.map((run) => run.name))];
const metrics = [
  "calls",
  "restCalls",
  "authCalls",
  "rpcCalls",
  "duplicateCalls",
  "databaseJsonBytes",
  "databaseRows",
  "browserRequests",
  "browserTransferredBytes",
  "ttfbMs",
  "domContentLoadedMs",
  "loadMs",
  "lcpMs",
  "contentReadyMs",
  "documentTransferBytes",
  "decodedDocumentBytes",
];
function summarize(source, name) {
  const runs = source.runs.filter((run) => run.name === name);
  return {
    trials: runs.length,
    statuses: runs.map((run) => run.status),
    errors: runs
      .flatMap((run) => (run.error ? [run.error] : []))
      .concat(runs.flatMap((run) => run.errors)),
    pdfRequests: runs.reduce((sum, run) => sum + run.pdfRequests.length, 0),
    attachmentRequests: runs.reduce(
      (sum, run) => sum + run.attachmentRequests.length,
      0,
    ),
    databaseResponseHeadersMs: range(
      runs.flatMap((run) => run.databaseHeadersMs),
    ),
    ...Object.fromEntries(
      metrics.map((key) => [key, range(runs.map((run) => run[key]))]),
    ),
  };
}
const rows = names.map((name) => ({
  name,
  before: summarize(before, name),
  after: summarize(after, name),
}));
const value = (row, phase, key) => row[phase][key]?.median ?? null;
const pair = (row, key) =>
  `${round(value(row, "before", key))} → ${round(value(row, "after", key))}`;
const readyRange = (row) =>
  ["before", "after"]
    .map((phase) => {
      const data = row[phase].contentReadyMs;
      return data
        ? `${round(data.median)} (${round(data.min)}–${round(data.max)})`
        : "unavailable";
    })
    .join(" → ");
const table = (filtered) =>
  [
    "| Page | REST / RPC / Auth calls before → after | Duplicate calls | DB JSON bytes | TTFB ms | Content ready ms | Browser transferred bytes |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...filtered.map(
      (row) =>
        `| ${row.name} | ${["before", "after"].map((phase) => ["restCalls", "rpcCalls", "authCalls"].map((key) => round(value(row, phase, key))).join(" / ")).join(" → ")} | ${pair(row, "duplicateCalls")} | ${pair(row, "databaseJsonBytes")} | ${pair(row, "ttfbMs")} | ${readyRange(row)} | ${pair(row, "browserTransferredBytes")} |`,
    ),
  ].join("\n");
const listNames = new Set([
  "resolutions",
  "ordinances",
  "sessions",
  "officials",
  "committees",
  "cms-resolutions",
  "cms-ordinances",
  "cms-sessions",
  "cms-officials",
  "cms-committees",
  "cms-documents",
]);
const listRuns = [before, after].map((source) => ({
  phase: source.phase,
  navigations: source.runs.filter((run) => listNames.has(run.name)).length,
  pdfRequests: source.runs
    .filter((run) => listNames.has(run.name))
    .reduce((sum, run) => sum + run.pdfRequests.length, 0),
  attachmentRequests: source.runs
    .filter((run) => listNames.has(run.name))
    .reduce((sum, run) => sum + run.attachmentRequests.length, 0),
}));
const queryPlans = await read("archive-query-plans.json");
const recordPrefetch = [before, after].map((source) => ({
  phase: source.phase,
  requests: source.runs
    .filter((run) => run.authenticated && !run.name.endsWith("-edit"))
    .flatMap((run) => run.network)
    .filter(
      (request) =>
        request.type === "Fetch" &&
        /^\/admin\/content\/[^/]+\/(?:view|edit)\//.test(request.path),
    ).length,
}));
const planRows = ["all", "term", "historical-term", "year", "term-year"].map(
  (scenario) => {
    const baseline = queryPlans.summary.find(
      (item) =>
        item.phase === "existing-indexes" &&
        item.scenario === scenario &&
        item.kind === "page",
    );
    const final = queryPlans.summary.find(
      (item) =>
        item.phase === "add-year-date" &&
        item.scenario === scenario &&
        item.kind === "page",
    );
    return `| ${scenario} | ${baseline.medianExecutionMs.toFixed(3)} → ${final.medianExecutionMs.toFixed(3)} | ${round(baseline.medianSharedHitBlocks)} → ${round(final.medianSharedHitBlocks)} | ${final.indexes.filter((name) => name !== "officials_pkey").join(", ")} |`;
  },
);
const text = `# Website performance audit — December 29, 2026\n
Measured with the production Next.js build on this Windows workstation, headless Chrome, 1440 × 1000, no CPU or network throttling. Three full navigations per route per phase; table values are medians. This is a controlled local fixture benchmark, **not hosted production timing**. The fixture has 1,500 resolutions, 600 ordinances, 120 sessions, 60 Legislative officials, 50 committees, 90 documents and 80 news articles. Every simulated Supabase REST, RPC and authentication request has a fixed 35 ms transport delay. Initial route warm-up and normal browser asset caching remain in each phase. Build IDs: before \`${before.methodology.buildId}\`; after \`${after.methodology.buildId}\`.\n
Content-ready timing starts immediately before a full page navigation and ends after the page's populated content is visible plus two animation frames. TTFB, DOMContentLoaded, load and last observed LCP are native Navigation/Performance Timing values. Every route waits for network-idle plus 100 ms before its accounting window closes; this includes normal Next link prefetch, shared layouts and metadata requests. CMS uses one signed-in tab so per-tab session protections remain active. No forms that change content are submitted. Fixture-only login is outside measurement windows.\n
REST counts are backend PostgREST HTTP requests, **not PostgreSQL statement counts**. RPC and Auth are shown separately. One REST request may execute additional database work for counts, joins, RLS or triggers; those SQL counts were not observable here. Duplicate counts mean identical HTTP method and URL within a page window; some are independent prefetch requests that legitimately repeat authorization. DB JSON bytes are decoded response bytes from the fixture after emulating the requested column projection, excluding authentication response bodies and including RPC JSON. Browser transferred bytes are actual CDP encoded transfer counts for the local HTTP responses including headers, scripts, styles, images and prefetch. The simulated DB bytes do not claim hosted compressed wire transfer sizes. Fetch instrumentation reads a cloned body and adds some equal instrumentation overhead to both phases.\n
## Public pages\n
${table(rows.filter((row) => !row.name.startsWith("cms-")))}\n
## CMS pages\n
${table(rows.filter((row) => row.name.startsWith("cms-")))}\n
Individual CMS View/Edit RSC requests during list/dashboard loading: ${recordPrefetch.map((phase) => `${phase.phase} ${phase.requests}`).join(" → ")} across the measured navigations. These speculative per-record requests were observed directly in browser network logs; row-action links now fetch their destination on demand. The separate after-cms-click.json check verifies that clicking Edit still opens its populated editor, outside every timing window. Authentication and permission checks still run for requested private pages.\n
## Browser loading metrics\n
| Page | DOMContentLoaded ms before → after | Load ms | Last observed LCP ms | DB HTTP response headers ms |\n| --- | ---: | ---: | ---: | ---: |\n${rows.map((row) => `| ${row.name} | ${pair(row, "domContentLoadedMs")} | ${pair(row, "loadMs")} | ${pair(row, "lcpMs")} | ${pair(row, "databaseResponseHeadersMs")} |`).join("\n")}\n
LCP is the last value observed before closing the settled page, not a field Core Web Vitals percentile. Three observations are insufficient to estimate production p75 or p95. Raw JSON includes all individual runs, min/max ranges, request counts, row counts, response-header latency and browser request metadata. HTTP request latency in this fixture reflects the imposed transport plus local work and cannot establish hosted database execution speed.\n
## Attachments\n
${listRuns.map((row) => `- ${row.phase}: ${row.navigations} list navigations, ${row.pdfRequests} PDF requests and ${row.attachmentRequests} archive/attachment requests.`).join("\n")}\n
The corpus deliberately includes PDF references on every seventh numbered document. Loading a list must not download those files. This check covers automatic list loading; opening a record or explicitly requesting an attachment is separate behavior.\n
## Local database query plans\n
An isolated PGlite PostgreSQL experiment used 75,000 synthetic resolutions, 300 officials, 27 years and nine terms. It modeled the relevant table columns and existing index shapes through migration 047, then ran the actual public list projection with three author LEFT JOINs, publication/scope/term/year filters, latest-date ordering, and LIMIT 25. Exact-count queries were measured separately. Each of four progressively indexed phases has three repetitions per scenario. These are local PostgreSQL planner diagnostics, not hosted Supabase timings. RLS/ownership triggers were not modeled, all observed shared-read block counts were zero, and CPU/cache behavior differs from hosted PostgreSQL.\n
| Page query | Local execution ms before → after, median | Shared buffer hits | Selected new index |\n| --- | ---: | ---: | --- |\n${planRows.join("\n")}\n
The confirmed index shapes are partial indexes on (date_approved DESC, id), (term_id, date_approved DESC, id), and (year, date_approved DESC, id), all restricted to published Legislative rows. The all-record page changed from a sequential scan of 54,545 matching rows plus top-N sort to an ordered index scan returning 25 rows. The historical-term query still took 120 ms with the global date index alone; the term/date index removed that scan. The year/date index also changed the historical-year exact count from a sequential scan (97.438 ms median) to an indexed count (8.068 ms median). The unfiltered exact count still scans all matching records; its remaining linear work is not eliminated by page pagination. Raw EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON), SQL, phase DDL, row counts and all repetitions are retained in archive-query-plans.json. No production indexes were applied by the benchmark.\n
## What could not be measured\n
- Hosted PostgreSQL statement counts, execution plans and real RLS execution cost without a SQL connection or enabled PostgREST plan access. Local query-plan experiments, if provided separately, must be labeled synthetic.\n- Vercel cold starts, CDN caching, hosted concurrency, regional network conditions and field Core Web Vitals.\n- Real Supabase compressed transfer sizes, production cache hit rates and production CPU/memory.\n- Every possible document search phrase, content size and permission combination. This benchmark samples the principal public and CMS routes; regression tests cover behavior separately.\n
## Reproduce\n
Build the intended phase with \`npm.cmd run build\`, then start one phase using \`node scripts/performance/audit-server.mjs baseline 3055\` (use \`after\` for the second phase). In another terminal run \`node scripts/performance/audit-browser.mjs baseline http://127.0.0.1:3055 3\`. Stop that owned server before building the next phase. Finish with \`node scripts/performance/audit-report.mjs\`. These launchers explicitly use fixture credentials and prevent the profiler from running against a hosted Supabase URL. No real data, roles or RLS settings are modified.\n`;
await writeFile(
  path.join(directory, "summary.json"),
  JSON.stringify(
    {
      methodology: { before: before.methodology, after: after.methodology },
      rows,
      listRuns,
      recordPrefetch,
    },
    null,
    2,
  ),
);
await writeFile(path.join(directory, "report.md"), text);
if (process.argv.includes("--update-doc")) {
  const target = path.resolve("docs/PERFORMANCE-AUDIT-20261229.md");
  const original = await readFile(target, "utf8");
  const begin = "<!-- BEGIN:browser-comparison -->";
  const end = "<!-- END:browser-comparison -->";
  if (!original.includes(begin) || !original.includes(end))
    throw new Error("The durable report comparison markers are missing.");
  const replacement = `${begin}\n\n## Before and after browser measurements\n
Medians from three observations per route and phase; content-ready values also show the minimum–maximum range in parentheses. There are 24 routes and 72 navigations per phase. Before build: \`${before.methodology.buildId}\`. After build: \`${after.methodology.buildId}\`. The same synthetic corpus and 35 ms transport delay were used in both phases. Changes in these local measurements do not predict a hosted production percentile. Natural prefetch is included.\n
### Public pages\n
${table(rows.filter((row) => !row.name.startsWith("cms-")))}\n
### CMS pages\n
${table(rows.filter((row) => row.name.startsWith("cms-")))}\n
The previously observed per-record CMS View/Edit RSC requests during list/dashboard loading changed from ${recordPrefetch[0].requests} to ${recordPrefetch[1].requests} across the measured navigations. The separate functional check in \`after-cms-click.json\` verifies that clicking Edit still opens the populated editor; this check is outside every performance window.\n
### Native browser loading metrics\n
| Page | DOMContentLoaded ms before → after | Load ms | Last observed LCP ms | DB HTTP response headers ms |\n| --- | ---: | ---: | ---: | ---: |\n${rows.map((row) => `| ${row.name} | ${pair(row, "domContentLoadedMs")} | ${pair(row, "loadMs")} | ${pair(row, "lcpMs")} | ${pair(row, "databaseResponseHeadersMs")} |`).join("\n")}\n
DB HTTP response headers are the median observed REST/RPC request latency, including the imposed 35 ms transport delay and local fixture work. They do not measure PostgreSQL execution time. Complete raw observations, request/row counts, decoded DB bytes, native timings and browser transfer metadata are in \`outputs/performance-audit-20261229/baseline.json\`, \`after.json\` and \`summary.json\`. The detailed generated report is \`report.md\` in that directory. No rerender or field Core Web Vitals percentile is inferred from these three observations.\n\n${end}`;
  const start = original.indexOf(begin);
  const finish = original.indexOf(end, start) + end.length;
  await writeFile(
    target,
    original.slice(0, start) + replacement + original.slice(finish),
  );
}
console.log(
  JSON.stringify({
    pages: rows.length,
    runs: before.runs.length + after.runs.length,
    errors: rows.flatMap((row) => [...row.before.errors, ...row.after.errors]),
    listRuns,
  }),
);
