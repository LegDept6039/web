import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const directory = path.resolve("outputs/phase1-deployment-20270101");
const read = async (name, optional = false) => {
  try {
    return JSON.parse(await readFile(path.join(directory, name), "utf8"));
  } catch (error) {
    if (optional && error.code === "ENOENT") return null;
    throw error;
  }
};
const production = await read("production-browser.json");
const preview = await read("preview-browser.json", true);
const manifest = await read("public-manifest.json");
if (
  preview &&
  preview.methodology.manifestSha256 !== production.methodology.manifestSha256
)
  throw new Error(
    "The production and Preview manifests differ; comparison refused.",
  );
const phases = [production, preview].filter(Boolean);
for (const phase of phases)
  if (phase.runs.length !== manifest.routes.length * phase.methodology.trials)
    throw new Error(
      `${phase.phase} is incomplete; refusing a complete-comparison report.`,
    );
const median = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};
const summarize = (source, name) => {
  if (!source) return null;
  const runs = source.runs.filter((row) => row.name === name);
  const metrics = [
    "ttfbMs",
    "domContentLoadedMs",
    "loadMs",
    "lcpMs",
    "contentReadyMs",
    "browserRequests",
    "browserTransferredBytes",
    "documentTransferredBytes",
    "visibleSupabaseRequests",
  ];
  return {
    observations: runs.length,
    ...Object.fromEntries(
      metrics.map((key) => {
        const values = runs.map((row) => row[key]).filter(Number.isFinite);
        return [
          key,
          {
            median: median(values),
            min: values.length ? Math.min(...values) : null,
            max: values.length ? Math.max(...values) : null,
          },
        ];
      }),
    ),
    statuses: runs.map((row) => row.status),
    errors: runs.flatMap((row) => [row.error, ...row.errors].filter(Boolean)),
    consoleErrors: [...new Set(runs.flatMap((row) => row.consoleErrors))],
    unsettled: runs.filter((row) => !row.settled).length,
    pdfAutoRequests: runs.reduce((sum, row) => sum + row.pdfAutoRequests, 0),
    attachmentRequests: runs.reduce(
      (sum, row) => sum + row.attachmentRequests,
      0,
    ),
    httpErrors: runs.flatMap((row) => row.httpErrors),
    failedRequests: runs.flatMap((row) => row.failedRequests),
    contentHashes: [...new Set(runs.map((row) => row.contentHash))],
    results: [...new Set(runs.map((row) => row.content.results))],
    pagination: runs[0]?.content.pagination,
    rows: runs.map((row) => row.content.rowCount),
  };
};
const rows = manifest.routes.map((route) => ({
  ...route,
  production: summarize(production, route.name),
  preview: summarize(preview, route.name),
}));
const number = (value) =>
  Number.isFinite(value)
    ? Math.round(value).toLocaleString("en-US")
    : "unavailable";
const pair = (row, key) =>
  `${number(row.production[key]?.median)} → ${row.preview ? number(row.preview[key]?.median) : "pending"}`;
const range = (data) =>
  data
    ? `${number(data.median)} (${number(data.min)}–${number(data.max)})`
    : "pending";
const ready = (row) =>
  `${range(row.production.contentReadyMs)} → ${range(row.preview?.contentReadyMs)}`;
const totals = phases.map((phase) => ({
  phase: phase.phase,
  observations: phase.runs.length,
  non200: phase.runs.filter((row) => row.status !== 200).length,
  pageErrors: phase.runs.filter((row) => row.error || row.errors.length).length,
  consoleErrors: phase.runs.filter((row) => row.consoleErrors.length).length,
  failedRequestNavigations: phase.runs.filter(
    (row) => row.failedRequests.length,
  ).length,
  pdfAutoRequests: phase.runs.reduce(
    (sum, row) => sum + row.pdfAutoRequests,
    0,
  ),
  listPdfAutoRequests: phase.runs
    .filter((row) => !row.name.endsWith("-detail"))
    .reduce((sum, row) => sum + row.pdfAutoRequests, 0),
  blockedWriteRequests: phase.blockedWriteRequests.length,
}));
const pdf = await Promise.all(
  ["production", "preview"].map((phase) => read(`${phase}-pdf.json`, true)),
);
let report = `# Phase 1 public deployment measurements\n\nThis is a real hosted-site measurement, without synthetic data or imposed transport delay. Current production was recorded before the requested Preview verification. ${preview ? "Preview used the same pinned route manifest and browser procedure." : "The matching Preview run is pending."} This compares deployment environments; it does not by itself establish a pre/post optimization improvement or identify the production commit. Custom-domain alias provenance must be verified separately.\n\n`;
report += `Production: ${production.methodology.origin}. Preview: ${preview?.methodology.origin ?? "pending"}. Manifest: ${production.methodology.manifestSha256}. Each phase uses ${production.methodology.trials} observations per route, headless ${production.methodology.browser},1440×1000, reduced motion, no CPU/network throttling. A fresh browser context is used for each trial. Browser request routing blocks every non-read method and disables browser HTTP cache consistently; CDN/server caches remain natural and are not purged. No login or data-changing forms are used.\n\nContent-ready is full navigation to the pinned populated-content selector plus two animation frames. TTFB/DCL/load/last observed LCP are native browser values. The network window then waits for load/network-idle plus100ms, with explicit timeout flags in raw data. Encoded bytes are actual CDP browser transfers including assets, response overhead and normal prefetch, not just the HTML or database JSON. Dates, warm server/CDN cache state, deployment region and network conditions can differ. Three trials do not establish field p75/p95 or concurrency capacity.\n\n`;
report += `## Public route measurements\n\nValues are production → Preview. Content-ready includes minimum–maximum in parentheses; other values are medians.\n\n| Page | TTFB ms | Content ready ms | Encoded browser bytes | Browser requests |\n| --- | ---: | ---: | ---: | ---: |\n${rows.map((row) => `| ${row.name} | ${pair(row, "ttfbMs")} | ${ready(row)} | ${pair(row, "browserTransferredBytes")} | ${pair(row, "browserRequests")} |`).join("\n")}\n\n`;
report += `## Native loading measurements\n\n| Page | DOMContentLoaded ms | Load ms | Last observed LCP ms |\n| --- | ---: | ---: | ---: |\n${rows.map((row) => `| ${row.name} | ${pair(row, "domContentLoadedMs")} | ${pair(row, "loadMs")} | ${pair(row, "lcpMs")} |`).join("\n")}\n\n`;
report += `## Read-only correctness and attachment observations\n\n${totals.map((phase) => `- ${phase.phase}: ${phase.observations} navigations; ${phase.non200} non-200 document responses; ${phase.pageErrors} navigations with page/harness errors; ${phase.consoleErrors} with console errors; ${phase.failedRequestNavigations} with failed network requests; ${phase.listPdfAutoRequests} automatic PDF requests on list/overview/search pages (${phase.pdfAutoRequests} across all pages); ${phase.blockedWriteRequests} non-read requests blocked.`).join("\n")}\n\nRaw results retain result counts, pagination labels, input/term values, linked record IDs and visible-content hashes so content differences are not mistaken for speed improvements. A changed hash is evidence to inspect, not proof of a defect: live content can change. Native load and LCP do not mean the page's data was already populated.\n\n`;
for (const result of pdf.filter(Boolean)) {
  report += `### ${result.phase} explicit PDF access\n\n${result.unavailable ?? "These separate range GETs occurred after all browser timing windows. They check response status/type and the PDF header while bounding observed body bytes; no complete PDF download time is claimed."}\n\n`;
  if (result.checks.length)
    report += `| Published PDF | HTTP | Content type | PDF header | Header response ms | Observed bytes |\n| --- | ---: | --- | --- | ---: | ---: |\n${result.checks.map((row) => `| ${row.url} | ${row.status ?? "unavailable"} | ${row.contentType ?? row.error ?? "unavailable"} | ${row.pdfMagic === true ? "yes" : "no/unavailable"} | ${number(row.headersMs)} | ${number(row.observedBodyBytes)} |`).join("\n")}\n\n`;
}
report += `## Unavailable measurements and limits\n\nBackend Supabase REST/RPC/SQL query counts, rows, database response bytes and query execution time are **unavailable** from the remote browser: most reads execute on the server. Browser-visible Supabase requests are recorded separately and must never be described as total database requests. Server query plans, RLS execution cost, cache-hit rates, CPU/memory, background jobs and server logs require separate authorized diagnostics. This public-only harness does not verify CMS authorization or publication workflows; the Phase1 regression and authenticated-preview checks cover those separately. No migrations, content edits, optimizations or deployments are performed by these scripts.\n\n## Reproduce\n\nThe production-discovered public-manifest.json is pinned and must not be regenerated between phases. Run:\n\n\`node scripts/performance/phase1-browser.mjs measure production https://www.municipalityofpinamungajan.com 3\`\n\n\`node scripts/performance/phase1-browser.mjs measure preview https://VERIFIED-PREVIEW.vercel.app 3\`\n\nThen run \`node scripts/performance/phase1-report.mjs\`. The initial route discovery command is \`node scripts/performance/phase1-browser.mjs discover production https://municipalityofpinamungajan.com 3\`; it refuses to overwrite an existing manifest. Preserve the original baseline artifacts.\n`;
await writeFile(
  path.join(directory, "public-comparison.json"),
  JSON.stringify(
    {
      rows,
      totals,
      methodology: {
        production: production.methodology,
        preview: preview?.methodology ?? null,
      },
      pdf,
    },
    null,
    2,
  ),
);
await writeFile(path.join(directory, "public-comparison.md"), report);
console.log(
  JSON.stringify({ routes: rows.length, totals, previewPending: !preview }),
);
