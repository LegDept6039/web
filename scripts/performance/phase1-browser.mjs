// Read-only live deployment measurements. No fixtures, credentials, or writes.
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const [
  mode = "discover",
  phase = "production",
  inputOrigin = "https://municipalityofpinamungajan.com",
  trialsRaw = "3",
] = process.argv.slice(2);
if (!["discover", "measure"].includes(mode))
  throw new Error("Use discover or measure.");
if (!/^[a-z0-9-]+$/.test(phase)) throw new Error("Use a plain phase label.");
const origin = new URL(inputOrigin).origin;
if (!origin.startsWith("https://"))
  throw new Error("Only authorized HTTPS public deployments are supported.");
const trials = Number(trialsRaw);
if (!Number.isSafeInteger(trials) || trials < 3 || trials > 5)
  throw new Error("Use three to five trials.");
const directory = path.resolve("outputs/phase1-deployment-20270101");
await mkdir(directory, { recursive: true });
const manifestPath = path.join(directory, "public-manifest.json");
if (mode === "measure") {
  try {
    await readFile(path.join(directory, `${phase}-browser.json`));
    throw new Error(
      "Preserve the existing phase measurements; use a new phase label for any rerun.",
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const hash = (value) => createHash("sha256").update(value).digest("hex");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const safeUrl = (value) => {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()])
    if (/token|secret|signature|authorization|bypass|credential|key/i.test(key))
      url.searchParams.set(key, "REDACTED");
  return url.toString();
};
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const blocked = [];
async function context() {
  const result = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await result.route("**/*", async (route) => {
    const request = route.request();
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      blocked.push({ method: request.method(), url: safeUrl(request.url()) });
      await route.abort("blockedbyclient");
    } else await route.continue();
  });
  return result;
}
async function snapshot(page) {
  return page.evaluate(() => {
    const text = (selector) =>
      document
        .querySelector(selector)
        ?.textContent?.replace(/\s+/g, " ")
        .trim() ?? null;
    return {
      title: document.title,
      heading: text("main h1"),
      results: text(".results-count"),
      pagination: [
        ...document.querySelectorAll("main nav[aria-label*='pagination']"),
      ].map((node) => node.textContent?.replace(/\s+/g, " ").trim()),
      rowCount: document.querySelectorAll(".legislative-table tbody tr").length,
      selectedTerms: [...document.querySelectorAll("select")].map((node) => ({
        value: node.value,
        label: node.selectedOptions[0]?.textContent,
      })),
      inputs: [
        ...document.querySelectorAll("main input:not([type=password])"),
      ].map((node) => ({
        placeholder: node.getAttribute("placeholder"),
        value: node.value,
      })),
      records: [...document.querySelectorAll("main a[href]")]
        .map((node) => ({
          href: node.getAttribute("href"),
          text: node.textContent?.replace(/\s+/g, " ").trim(),
        }))
        .filter((node) =>
          /\/legislative\/(?:resolutions|ordinances|sessions|documents)\/[^/?#]+/.test(
            node.href ?? "",
          ),
        )
        .slice(0, 30),
      mainText:
        document
          .querySelector("main")
          ?.textContent?.replace(/\s+/g, " ")
          .trim() ?? "",
      scripts: [...document.scripts].map((node) => node.src).filter(Boolean),
    };
  });
}

try {
  if (mode === "discover") {
    try {
      await readFile(manifestPath);
      throw new Error(
        "Manifest already exists. Preserve the pinned baseline manifest.",
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const browserContext = await context();
    const page = await browserContext.newPage();
    const definitions = [
      ["home", "/", ".hero-image,main h1"],
      ["news", "/news", ".news-card,.empty-state"],
      ["departments", "/departments", "main a[href*='/departments/']"],
      ["legislative", "/legislative", "main h1"],
      [
        "resolutions",
        "/legislative/resolutions?term=all",
        ".legislative-table tbody tr,.empty-state",
      ],
      [
        "ordinances",
        "/legislative/ordinances?term=all",
        ".legislative-table tbody tr,.empty-state",
      ],
      ["sessions", "/legislative/sessions", ".session-grid,.empty-state"],
      ["officials", "/legislative/members", ".official-card,.empty-state"],
      [
        "committees",
        "/legislative/committees",
        ".committee-entry,.empty-state",
      ],
      [
        "documents",
        "/legislative/documents?term=all",
        "main .info-card,main section",
      ],
      [
        "global-search",
        "/search?q=budget",
        ".results-count,.document-list,.empty-state",
      ],
    ];
    const routes = [],
      discovery = [],
      pdfLinks = [];
    let canonicalOrigin = origin;
    for (const [name, routePath, ready] of definitions) {
      const response = await page.goto(canonicalOrigin + routePath, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      canonicalOrigin = new URL(page.url()).origin;
      await page
        .locator(ready)
        .first()
        .waitFor({ state: "visible", timeout: 20000 })
        .catch(() => {});
      const data = await snapshot(page);
      const actual = new URL(page.url());
      const item = { name, path: actual.pathname + actual.search, ready };
      routes.push(item);
      discovery.push({ ...item, status: response?.status(), ...data });
      const detailPrefix = {
        news: "/news/",
        departments: "/departments/",
        resolutions: "/legislative/resolutions/",
        ordinances: "/legislative/ordinances/",
        sessions: "/legislative/sessions/",
        documents: "/legislative/documents/",
      }[name];
      if (detailPrefix) {
        const candidate = await page
          .locator(`main a[href^='${detailPrefix}']`)
          .first()
          .getAttribute("href")
          .catch(() => null);
        if (candidate)
          routes.push({
            name: `${name}-detail`,
            path: candidate,
            ready:
              name === "news"
                ? ".article-body,main article"
                : name === "departments"
                  ? "main h1"
                  : name === "sessions"
                    ? ".session-detail,main h1"
                    : ".record-body,.record-detail,main h1",
          });
      }
      if (["resolutions", "ordinances", "sessions"].includes(name)) {
        const params = new URLSearchParams(actual.search);
        params.set("page", "2");
        routes.push({
          name: `${name}-page2`,
          path: `${actual.pathname}?${params}`,
          ready,
        });
        if (name !== "sessions") {
          params.delete("page");
          params.set("q", "budget");
          routes.push({
            name: `${name}-search`,
            path: `${actual.pathname}?${params}`,
            ready,
          });
        }
      }
      console.log(
        JSON.stringify({
          discovery: name,
          status: response?.status(),
          path: item.path,
          records: data.rowCount,
        }),
      );
    }
    for (const route of routes.filter(
      (row) =>
        row.name.endsWith("-detail") &&
        /resolutions|ordinances|sessions|documents/.test(row.name),
    )) {
      await page.goto(canonicalOrigin + route.path, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      const links = await page.locator("main a[href]").evaluateAll((nodes) =>
        nodes
          .map((node) => ({
            href: node.href,
            text: node.textContent?.trim(),
          }))
          .filter((node) =>
            /pdf|attachment|archive/i.test(`${node.href} ${node.text}`),
          ),
      );
      for (const link of links) {
        const url = new URL(link.href);
        if (
          url.protocol === "https:" &&
          !safeUrl(url.toString()).includes("REDACTED")
        )
          pdfLinks.push({ page: route.path, ...link });
      }
    }
    const manifest = {
      capturedAt: new Date().toISOString(),
      canonicalOrigin,
      discoveryOrigin: origin,
      query: "budget",
      routes,
      pdfLinks: [...new Map(pdfLinks.map((row) => [row.href, row])).values()],
      discovery,
      writeRequestsBlocked: blocked,
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    await browserContext.close();
    console.log(
      JSON.stringify({
        manifest: manifestPath,
        origin: canonicalOrigin,
        routes: routes.length,
        pdfLinks: manifest.pdfLinks.length,
      }),
    );
  } else {
    const manifestText = await readFile(manifestPath, "utf8"),
      manifest = JSON.parse(manifestText),
      runs = [];
    const startedAt = new Date().toISOString();
    const output = path.join(directory, `${phase}-browser.json`);
    for (let trial = 1; trial <= trials; trial++) {
      const browserContext = await context();
      for (const route of manifest.routes) {
        const page = await browserContext.newPage(),
          cdp = await browserContext.newCDPSession(page);
        await cdp.send("Network.enable");
        const requests = new Map(),
          errors = [],
          consoleErrors = [];
        cdp.on("Network.requestWillBeSent", (event) =>
          requests.set(event.requestId, {
            url: safeUrl(event.request.url),
            method: event.request.method,
            type: event.type,
            start: event.timestamp,
          }),
        );
        cdp.on("Network.responseReceived", (event) => {
          const row = requests.get(event.requestId);
          if (!row) return;
          Object.assign(row, {
            status: event.response.status,
            mime: event.response.mimeType,
            ttfbMs: (event.timestamp - row.start) * 1000,
            fromDiskCache: event.response.fromDiskCache,
            fromServiceWorker: event.response.fromServiceWorker,
            headers: Object.fromEntries(
              Object.entries(event.response.headers).filter(([key]) =>
                /^(?:cache-control|age|server|x-vercel-id|x-vercel-cache|x-nextjs-cache|content-type|content-length|server-timing|etag)$/i.test(
                  key,
                ),
              ),
            ),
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
        cdp.on("Network.loadingFailed", (event) => {
          const row = requests.get(event.requestId);
          if (row) row.failure = event.errorText;
        });
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (event) => {
          if (event.type() === "error")
            consoleErrors.push(event.text().slice(0, 500));
        });
        await page.addInitScript(() => {
          window.__phase1Lcp = null;
          try {
            new PerformanceObserver((list) => {
              window.__phase1Lcp = list.getEntries().at(-1)?.startTime ?? null;
            }).observe({ type: "largest-contentful-paint", buffered: true });
          } catch {}
        });
        const start = performance.now(),
          wallStart = Date.now();
        let status = null,
          error = null,
          contentReadyMs = null,
          settled = true;
        try {
          const response = await page.goto(origin + route.path, {
            waitUntil: "domcontentloaded",
            timeout: 60000,
          });
          status = response?.status() ?? null;
          await page
            .locator(route.ready)
            .first()
            .waitFor({ state: "visible", timeout: 20000 });
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
          );
          contentReadyMs = performance.now() - start;
          await page.waitForLoadState("load", { timeout: 15000 }).catch(() => {
            settled = false;
          });
          await page
            .waitForLoadState("networkidle", { timeout: 10000 })
            .catch(() => {
              settled = false;
            });
          await pause(100);
        } catch (failure) {
          error = failure.message.split("\n")[0];
        }
        const timing = await page
          .evaluate(() => {
            const nav = performance.getEntriesByType("navigation")[0];
            return nav
              ? {
                  ttfbMs: nav.responseStart,
                  domContentLoadedMs: nav.domContentLoadedEventEnd || null,
                  loadMs: nav.loadEventEnd || null,
                  documentTransferredBytes: nav.transferSize,
                  documentEncodedBytes: nav.encodedBodySize,
                  documentDecodedBytes: nav.decodedBodySize,
                  lcpMs: window.__phase1Lcp,
                }
              : {};
          })
          .catch(() => ({}));
        const data = await snapshot(page).catch(() => ({})),
          network = [...requests.values()];
        const mainText = data.mainText ?? "";
        delete data.mainText;
        const result = {
          name: route.name,
          path: route.path,
          trial,
          startedAt: new Date(wallStart).toISOString(),
          measuredWindowMs: performance.now() - start,
          status,
          finalUrl: safeUrl(page.url()),
          error,
          errors,
          consoleErrors,
          settled,
          contentReadyMs,
          ...timing,
          browserRequests: network.length,
          browserTransferredBytes: network.reduce(
            (sum, row) => sum + (row.transferredBytes || 0),
            0,
          ),
          pdfAutoRequests: network.filter(
            (row) =>
              /\.pdf(?:$|[?#])/i.test(row.url) ||
              /application\/pdf/i.test(row.mime ?? ""),
          ).length,
          attachmentRequests: network.filter((row) =>
            /\/api\/(?:archive|documents)|\/storage\//i.test(row.url),
          ).length,
          visibleSupabaseRequests: network.filter((row) =>
            /\.supabase\.(?:co|in)\//i.test(row.url),
          ).length,
          failedRequests: network.filter((row) => row.failure),
          httpErrors: network.filter((row) => row.status >= 400),
          contentHash: hash(mainText),
          content: data,
          network,
        };
        runs.push(result);
        await writeFile(
          output,
          JSON.stringify(
            {
              phase,
              startedAt,
              finishedAt: new Date().toISOString(),
              methodology: {
                origin,
                browser: browser.version(),
                trials,
                viewport: "1440x1000",
                manifestSha256: hash(manifestText),
                fixture: false,
                cpuThrottling: false,
                networkThrottling: false,
                cache:
                  "Fresh browser context per trial; normal site prefetch retained. Routing blocks non-read methods and disables browser HTTP cache consistently in both phases; server/CDN caches are not purged.",
                accounting:
                  "Full navigation until populated selector plus2RAF, then load/network-idle+100ms. No server instrumentation. Backend SQL/REST counts and execution times are unavailable.",
                blockedMethods:
                  "Only GET/HEAD/OPTIONS permitted; no authentication or data-writing forms submitted.",
              },
              runs,
              blockedWriteRequests: blocked,
            },
            null,
            2,
          ),
        );
        console.log(
          JSON.stringify({
            name: route.name,
            trial,
            status,
            readyMs: Math.round(contentReadyMs ?? 0),
            bytes: result.browserTransferredBytes,
            requests: network.length,
            pdfAuto: result.pdfAutoRequests,
            error,
          }),
        );
        await cdp.detach();
        await page.close();
      }
      await browserContext.close();
    }
    const pdfChecks = [];
    const skipPdfProbe = process.env.PHASE1_SKIP_PDF_PROBE === "1";
    for (const candidate of skipPdfProbe ? [] : manifest.pdfLinks.slice(0, 3)) {
      const url = new URL(candidate.href);
      if (url.origin === manifest.canonicalOrigin)
        url.host = new URL(origin).host;
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), 30000),
        start = performance.now();
      try {
        const response = await fetch(url, {
          headers: { Range: "bytes=0-65535" },
          signal: controller.signal,
        });
        const headersMs = performance.now() - start,
          reader = response.body?.getReader();
        let bytes = 0,
          prefix = "";
        if (reader)
          while (bytes < 131072) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!bytes) prefix = new TextDecoder().decode(value.slice(0, 5));
            bytes += value.byteLength;
          }
        await reader?.cancel();
        pdfChecks.push({
          page: candidate.page,
          url: safeUrl(url.toString()),
          status: response.status,
          contentType: response.headers.get("content-type"),
          contentRange: response.headers.get("content-range"),
          contentLength: response.headers.get("content-length"),
          headersMs,
          observedBodyBytes: bytes,
          pdfMagic: prefix === "%PDF-",
          durationMs: performance.now() - start,
          boundedRangeRequest: true,
        });
      } catch (failure) {
        pdfChecks.push({
          page: candidate.page,
          url: safeUrl(url.toString()),
          error: failure.message,
          durationMs: performance.now() - start,
        });
      } finally {
        clearTimeout(timer);
      }
    }
    await writeFile(
      path.join(directory, `${phase}-pdf.json`),
      JSON.stringify(
        {
          phase,
          scope:
            "Explicit bounded public PDF reads after all browser timing windows; not list-loading downloads",
          checks: pdfChecks,
          skippedExplicitProbe: skipPdfProbe,
          unavailable: skipPdfProbe
            ? "Explicit PDF probe skipped because the user confirmed the Synology archive is down. Normal document-detail navigation and viewer requests remain unchanged; end-to-end PDF delivery cannot be passed."
            : !manifest.pdfLinks.length
              ? "No public PDF link found on representative published record/session/document details during discovery."
              : null,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        phase,
        navigations: runs.length,
        pdfChecks: pdfChecks.length,
        browserErrors: runs.filter((row) => row.error || row.errors.length)
          .length,
      }),
    );
  }
} finally {
  await browser.close();
}
