// Same-corpus whole-site local production benchmark. Browsing and fixture authentication only.
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const [phase = "baseline", origin = "http://127.0.0.1:3055", trialsRaw = "3"] =
  process.argv.slice(2);
const directory = path.resolve("outputs/performance-audit-20261229");
const trials = Number(trialsRaw);
if (!Number.isSafeInteger(trials) || trials < 1 || trials > 10)
  throw new Error("Use 1–10 trials.");
await mkdir(directory, { recursive: true });
if (phase === "after")
  await writeFile(
    path.join(directory, "after-cms-click.json"),
    JSON.stringify(
      {
        phase,
        result: "NOT_RUN",
        buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
      },
      null,
      2,
    ),
  );
const office = "10000000-0000-4000-8000-000000000004";
const term = "20000000-0000-4000-8000-000000000001";
const cms = (suffix) => `/admin/content${suffix}?office=${office}&term=${term}`;
const publicRoutes = [
  ["home", "/", ".hero-image"],
  ["news", "/news", ".news-card"],
  ["news-detail", "/news/performance-news-1", ".article-body"],
  ["departments", "/departments", "main a[href*='/departments/']"],
  ["department-detail", "/departments/mho", "main h1"],
  ["resolutions", "/legislative/resolutions", ".legislative-table tbody tr"],
  [
    "resolution-detail",
    "/legislative/resolutions/perf-resolutions-1",
    ".record-body",
  ],
  ["ordinances", "/legislative/ordinances", ".legislative-table tbody tr"],
  [
    "ordinance-detail",
    "/legislative/ordinances/perf-ordinances-1",
    ".record-body",
  ],
  ["sessions", "/legislative/sessions", ".session-grid > *"],
  ["session-detail", "/legislative/sessions/perf-session-1", "main h1"],
  ["officials", "/legislative/members", ".official-card"],
  ["committees", "/legislative/committees", ".committee-entry"],
];
const cmsRoutes = [
  ["cms-dashboard", cms(""), ".legislative-summary-grid"],
  ...[
    "resolutions",
    "ordinances",
    "sessions",
    "officials",
    "committees",
    "documents",
  ].map((key) => [`cms-${key}`, cms(`/${key}`), "main .admin-table tbody tr"]),
  [
    "cms-resolution-edit",
    cms("/resolutions/edit/perf-resolutions-1"),
    'input[name="title"]',
  ],
  [
    "cms-ordinance-edit",
    cms("/ordinances/edit/perf-ordinances-1"),
    'input[name="title"]',
  ],
  [
    "cms-official-edit",
    cms("/officials/edit/perf-official-1"),
    'input[name="name"]',
  ],
  [
    "cms-session-edit",
    cms("/sessions/edit/perf-session-1"),
    'input[name="name"]',
  ],
];
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const runs = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function dbRows(start, end) {
  const text = await readFile(
    path.join(directory, `${phase}-server-fetches.ndjson`),
    "utf8",
  );
  return text
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((row) => row.startedAt >= start && row.startedAt <= end);
}
async function visit(context, route, trial, authenticated, existingPage) {
  const [name, routePath, ready] = route;
  const page = existingPage || (await context.newPage());
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const requests = new Map(),
    errors = [];
  cdp.on("Network.requestWillBeSent", (event) => {
    const url = new URL(event.request.url);
    requests.set(event.requestId, {
      path: url.origin === origin ? url.pathname : `[external]${url.pathname}`,
      type: event.type,
      method: event.request.method,
      start: event.timestamp,
    });
  });
  cdp.on("Network.responseReceived", (event) => {
    const row = requests.get(event.requestId);
    if (row)
      Object.assign(row, {
        status: event.response.status,
        mime: event.response.mimeType,
        ttfbMs: (event.timestamp - row.start) * 1000,
      });
  });
  cdp.on("Network.loadingFinished", (event) => {
    const row = requests.get(event.requestId);
    if (row)
      Object.assign(row, {
        transferredBytes: event.encodedDataLength,
        durationMs: (event.timestamp - row.start) * 1000,
      });
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__auditLcp = null;
    new PerformanceObserver((list) => {
      window.__auditLcp = list.getEntries().at(-1)?.startTime ?? null;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const startedAt = Date.now(),
    started = performance.now();
  let status,
    error = null,
    contentReadyMs = null;
  try {
    const response = await page.goto(origin + routePath, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    status = response?.status();
    await page
      .locator(ready)
      .first()
      .waitFor({ state: "visible", timeout: 15000 });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    contentReadyMs = performance.now() - started;
    await page
      .waitForLoadState("networkidle", { timeout: 10000 })
      .catch(() => {});
    await pause(100);
  } catch (failure) {
    error = failure.message.split("\n")[0];
  }
  const finishedAt = Date.now();
  const timing = await page
    .evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      return nav
        ? {
            ttfbMs: nav.responseStart,
            domContentLoadedMs: nav.domContentLoadedEventEnd,
            loadMs: nav.loadEventEnd,
            decodedDocumentBytes: nav.decodedBodySize,
            encodedDocumentBytes: nav.encodedBodySize,
            documentTransferBytes: nav.transferSize,
            lcpMs: window.__auditLcp,
          }
        : {};
    })
    .catch(() => ({}));
  const fetches = await dbRows(startedAt, finishedAt);
  const signatures = new Set();
  let duplicateCalls = 0;
  for (const row of fetches) {
    if (signatures.has(row.signature)) duplicateCalls++;
    signatures.add(row.signature);
  }
  const network = [...requests.values()];
  const result = {
    name,
    path: routePath,
    trial,
    authenticated,
    startedAt,
    finishedAt,
    status,
    error,
    errors,
    contentReadyMs,
    ...timing,
    calls: fetches.length,
    restCalls: fetches.filter((row) => row.kind === "rest").length,
    authCalls: fetches.filter((row) => row.kind === "auth").length,
    rpcCalls: fetches.filter((row) => row.kind === "rpc").length,
    duplicateCalls,
    databaseJsonBytes: fetches
      .filter((row) => row.kind !== "auth")
      .reduce((sum, row) => sum + row.bodyBytes, 0),
    databaseHeadersMs: fetches
      .filter((row) => row.kind !== "auth")
      .map((row) => row.headersMs),
    databaseRows: fetches
      .filter((row) => row.kind === "rest")
      .reduce((sum, row) => sum + (row.rows || 0), 0),
    browserRequests: network.length,
    browserTransferredBytes: network.reduce(
      (sum, row) => sum + (row.transferredBytes || 0),
      0,
    ),
    pdfRequests: network.filter(
      (row) =>
        /\.pdf(?:$|\?)/i.test(row.path) || row.mime === "application/pdf",
    ),
    attachmentRequests: network.filter((row) =>
      /\/api\/archive|\/api\/documents|\/documents\/.*\.pdf|\/storage\//i.test(
        row.path,
      ),
    ),
    recordPrefetchRequests: network.filter(
      (row) =>
        authenticated &&
        name.startsWith("cms-") &&
        !name.endsWith("-edit") &&
        row.type === "Fetch" &&
        /^\/admin\/content\/[^/]+\/(?:view|edit)\//.test(row.path),
    ),
    fetches,
    network,
  };
  runs.push(result);
  await writeFile(
    path.join(directory, `${phase}.json`),
    JSON.stringify(
      {
        phase,
        methodology: {
          environment:
            "Local Next production build with deterministic synthetic Supabase transport",
          origin,
          buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
          browser: browser.version(),
          viewport: "1440x1000",
          networkThrottling: false,
          cpuThrottling: false,
          fixtureLatencyMs: 35,
          trials,
          corpus:
            "1500 resolutions, 600 ordinances, 120 sessions, 60 legislative officials, 50 committees, 90 documents, 80 news",
          timer:
            "Full document navigation to required real content plus two animation frames. Public routes use fresh tabs; CMS routes reuse the authenticated tab. Navigation Timing also recorded.",
          scope:
            "Fetch counts include metadata, layouts and natural Next prefetch from navigation start through network-idle+100ms. Auth setup is excluded.",
          caveats:
            "Fixture emulates row filters/projection/transport, not PostgreSQL execution or RLS cost. Latency is imposed. No Vercel or hosted SQL plan measurement.",
        },
        runs,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      name,
      trial,
      status,
      calls: result.calls,
      bytes: result.databaseJsonBytes,
      readyMs: contentReadyMs === null ? null : Math.round(contentReadyMs),
      error,
    }),
  );
  await cdp.detach();
  if (!existingPage) await page.close();
}
try {
  for (let trial = 1; trial <= trials; trial++) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    for (const route of publicRoutes) await visit(context, route, trial, false);
    const login = await context.newPage();
    await login.goto(origin + "/login");
    await login.getByLabel("Username", { exact: true }).fill("vmo");
    await login
      .getByLabel("Password", { exact: true })
      .fill("TestPassword123!");
    await login.getByRole("button", { name: "Sign in", exact: true }).click();
    await login.waitForURL(/\/admin(?:\?|$)/, { timeout: 30000 });
    await login.waitForLoadState("networkidle");
    for (const route of cmsRoutes)
      await visit(context, route, trial, true, login);
    if (phase === "after" && trial === trials) {
      // Outside every timing/accounting window: confirm deferred record navigation still works.
      await login.goto(origin + cms("/resolutions"));
      const edit = login
        .getByRole("link", { name: "Edit", exact: true })
        .first();
      await edit.waitFor({ state: "visible" });
      const href = await edit.getAttribute("href");
      await edit.click();
      await login.waitForURL(/\/admin\/content\/resolutions\/edit\//);
      await login
        .getByLabel("Title", { exact: true })
        .waitFor({ state: "visible" });
      await writeFile(
        path.join(directory, "after-cms-click.json"),
        JSON.stringify(
          {
            phase,
            result: "PASS",
            buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
            behavior:
              "Clicking a CMS Edit link opens its populated editor after speculative row-action prefetch is disabled",
            path: new URL(login.url()).pathname,
            target: href,
            timingScope:
              "Separate functional check after all benchmark windows; excluded from reported performance statistics",
          },
          null,
          2,
        ),
      );
    }
    await login.close();
    await context.close();
  }
} finally {
  await browser.close();
}
