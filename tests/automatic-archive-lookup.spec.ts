import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const statePath = "tmp/automatic-archive-fixture-state.json";
const logPath = "tmp/automatic-archive-fixture-calls.jsonl";
const sample = readFileSync("public/documents/sample-legislative-document.pdf");
const resolution = "motion-resolution-authored";
const ordinance = "motion-ordinance-authored";
const numbered = "Resolution/2026/RN0012026.pdf";
const numberedOrdinance = "Ordinance/2026/ON0022026.pdf";
const readerUrl = (path: string) => `https://reader.example.test/${path}`;
const detail = (id = resolution, collection = "resolutions") =>
  `/legislative/${collection}/${id}`;
const lookup = (path: string) =>
  `/api/archive/published?${new URLSearchParams({ path })}`;
type ReaderFile = "pdf" | "html" | "redirect" | "error" | "unavailable";
type FixtureState = {
  reset: string;
  records: Record<string, Record<string, unknown>>;
  readerFiles: Record<string, ReaderFile>;
  lookupFailure?: boolean;
};
type FetchCall = {
  url: string;
  method: string;
  cache?: string;
  redirect?: string;
  credentials?: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
};
let state: FixtureState;
function updateFixture(extra: Partial<FixtureState>) {
  state = { ...state, ...extra };
  writeFileSync(statePath, JSON.stringify(state));
}
function calls(): FetchCall[] {
  return readFileSync(logPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FetchCall);
}
function applicationWrites() {
  return calls().filter(
    (call) =>
      new URL(call.url).hostname === "fixture.supabase.test" &&
      !new URL(call.url).pathname.startsWith("/rest/v1/rpc/") &&
      !["GET", "HEAD"].includes(call.method),
  );
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function expectLegacy(page: Page, collection = "resolution") {
  await expect(
    page.getByRole("link", {
      name:
        collection === "resolution"
          ? "Open PDF in new tab"
          : "View PDF document",
      exact: true,
    }),
  ).toHaveAttribute("href", `https://legacy.example.test/${collection}.pdf`);
}
async function expectNoResolutionFooter(page: Page) {
  await expect(page.locator(".record-attachment")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Document Attachment", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "View PDF document", exact: true }),
  ).toHaveCount(0);
}
async function expectPdfMissing(page: Page) {
  await expect(
    page.getByRole("status").filter({ hasText: "PDF not found" }),
  ).toBeVisible();
  await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  await expectNoResolutionFooter(page);
  await expectLegacy(page);
  await expect(
    page.getByRole("link", { name: "Back to resolutions", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
}
async function expectReader(page: Page, path: string) {
  await expect(page.locator(".record-pdf-preview iframe")).toHaveAttribute(
    "src",
    readerUrl(path),
  );
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute("href", readerUrl(path));
}

test.beforeEach(async ({ context }) => {
  mkdirSync("tmp", { recursive: true });
  writeFileSync(logPath, "");
  state = {
    reset: randomUUID(),
    records: {
      [resolution]: { number: "001-2026", archive_path: null },
      [ordinance]: { number: "Ordinance No. 002-2026", archive_path: null },
    },
    readerFiles: { [numbered]: "pdf", [numberedOrdinance]: "pdf" },
  };
  updateFixture({});
  await context.route("https://reader.example.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: sample,
    }),
  );
});

test("published numbered records discover NAS PDFs and resolutions show a single PDF control", async ({
  page,
}, info) => {
  for (const [collection, id, path, legacy] of [
    ["resolutions", resolution, numbered, "resolution"],
    ["ordinances", ordinance, numberedOrdinance, "ordinance"],
  ]) {
    const pdfResponse = page.waitForResponse(
      (response) => response.url() === readerUrl(path),
    );
    await page.goto(detail(id, collection));
    expect((await pdfResponse).status()).toBe(200);
    await expectReader(page, path);
    if (collection === "resolutions") {
      await expectNoResolutionFooter(page);
      await expect(
        page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByText("PDF not found", { exact: true }),
      ).toHaveCount(0);
    } else {
      await expectLegacy(page, legacy);
      await expect(page.locator(".record-attachment")).toBeVisible();
    }
    await noOverflow(page);
    await page.locator(".record-pdf-preview iframe").scrollIntoViewIfNeeded();
    // Chrome's native PDF viewer paints after the successful PDF response.
    await page.waitForTimeout(750);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    });
    await page.mouse.move(200, 200);
    await page.screenshot({
      path: info.outputPath(`${collection}-automatic-nas-pdf.png`),
      fullPage: true,
      // A scrolled full-page capture includes normally offscreen fixed items.
      style: ".skip-link:not(:focus) { visibility: hidden; }",
    });
  }
  expect(applicationWrites()).toEqual([]);
});

test("missing PDF feedback is replaced by the discovered file on refresh without a CMS edit", async ({
  page,
}, info) => {
  updateFixture({ readerFiles: {} });
  const recordsBefore = structuredClone(state.records);
  await page.goto(detail());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 001-2026",
  );
  await expectPdfMissing(page);
  await expect(page.locator(".record-body")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("resolution-pdf-not-found.png"),
    fullPage: true,
  });

  updateFixture({ readerFiles: { [numbered]: "pdf" } });
  await page.reload();
  await expectReader(page, numbered);
  await expectNoResolutionFooter(page);
  await expect(page.getByText("PDF not found", { exact: true })).toHaveCount(0);
  expect(state.records).toEqual(recordsBefore);
  expect(state.records[resolution].archive_path).toBeNull();
  expect(applicationWrites()).toEqual([]);
  expect(
    calls().filter(
      (call) => call.url === readerUrl(numbered) && call.method === "HEAD",
    ).length,
  ).toBeGreaterThanOrEqual(2);
});

test("reader errors, redirects and non-PDF responses show PDF not found with the legacy link", async ({
  page,
}) => {
  for (const file of ["html", "redirect", "unavailable", "error"] as const) {
    updateFixture({ readerFiles: { [numbered]: file } });
    await page.goto(detail());
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Resolution No. 001-2026",
    );
    await expectPdfMissing(page);
  }
  const heads = calls().filter((call) => call.url === readerUrl(numbered));
  expect(heads).toHaveLength(4);
  for (const head of heads) {
    expect(head).toMatchObject({
      method: "HEAD",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      headers: { accept: "application/pdf" },
    });
    expect(head.headers).not.toHaveProperty("authorization");
    expect(head.headers).not.toHaveProperty("apikey");
    expect(head.headers).not.toHaveProperty("cookie");
  }
  expect(applicationWrites()).toEqual([]);
});

test("a resolution without any reachable PDF keeps its record readable with clear missing-file feedback", async ({
  page,
}) => {
  updateFixture({
    records: {
      ...state.records,
      [resolution]: { number: "001-2026", archive_path: null, pdf_url: null },
    },
    readerFiles: {},
  });
  await page.goto(detail());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 001-2026",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "PDF not found" }),
  ).toBeVisible();
  await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveCount(0);
  await expectNoResolutionFooter(page);
  await expect(page.locator(".record-body")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to resolutions", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
  expect(applicationWrites()).toEqual([]);
});

test("anonymous publication lookup preserves official zeros and excludes unbound or private paths", async ({
  request,
}) => {
  for (const path of [numbered, numberedOrdinance]) {
    const result = await request.get(lookup(path));
    expect(result.status()).toBe(200);
    expect(result.headers()["cache-control"]).toContain("no-store");
    expect(await result.json()).toEqual({ published: true, path });
  }
  for (const path of [
    "Resolution/2026/RN12026.pdf",
    "Resolution/2026/RN0992026.pdf",
    "Resolution/2026/Private.pdf",
    "Resolution/2026/Executive.pdf",
    "Resolution/2025/WrongYear.pdf",
    "Ordinance/2026/ON22026.pdf",
  ]) {
    const result = await request.get(lookup(path));
    expect(result.status(), path).toBe(404);
    expect(result.headers()["cache-control"]).toContain("no-store");
  }
  const rpcCalls = calls().filter((call) =>
    call.url.endsWith("/rest/v1/rpc/is_published_numbered_archive_pdf"),
  );
  expect(rpcCalls.length).toBeGreaterThan(0);
  for (const call of rpcCalls) {
    expect(call).toMatchObject({
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: { apikey: "sb_publishable_fixture" },
    });
    expect(call.headers).not.toHaveProperty("authorization");
    expect(Object.keys(call.body || {})).toEqual(["p_path"]);
  }
});

test("draft, executive and ambiguously numbered records cannot authorize automatic files", async ({
  page,
  request,
}) => {
  for (const change of [{ published: false }, { content_scope: "executive" }]) {
    updateFixture({
      records: {
        ...state.records,
        [resolution]: { number: "001-2026", archive_path: null, ...change },
      },
    });
    expect((await request.get(lookup(numbered))).status()).toBe(404);
    await page.goto(detail());
    await expect(page.locator(".record-detail")).toHaveCount(0);
    await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  }
  updateFixture({
    records: {
      ...state.records,
      [resolution]: { number: "001-2026", archive_path: null },
      "motion-resolution-mass_motion": {
        number: "001-2026",
        archive_path: null,
      },
    },
  });
  expect((await request.get(lookup(numbered))).status()).toBe(404);
  await page.goto(detail());
  await expectPdfMissing(page);
});

test("an existing private file binding reserves the path against automatic discovery", async ({
  page,
  request,
}) => {
  updateFixture({
    records: {
      ...state.records,
      "archive-private": { archive_path: numbered, published: false },
    },
  });
  expect((await request.get(lookup(numbered))).status()).toBe(404);
  await page.goto(detail());
  await expectPdfMissing(page);
});

test("explicit custom PDFs show failure feedback without trying a different numbered file", async ({
  page,
  request,
}) => {
  const custom = "Resolution/2026/Scanned copy (1).pdf";
  const customUrl = readerUrl("Resolution/2026/Scanned%20copy%20(1).pdf");
  for (const file of [
    undefined,
    "html",
    "redirect",
    "unavailable",
    "error",
  ] as const) {
    updateFixture({
      records: {
        ...state.records,
        [resolution]: { number: "001-2026", archive_path: custom },
      },
      readerFiles: { [numbered]: "pdf", ...(file ? { [custom]: file } : {}) },
    });
    await page.goto(detail());
    await expectPdfMissing(page);
  }
  const heads = calls().filter((call) => call.method === "HEAD");
  expect(heads).toHaveLength(5);
  expect(heads.every((call) => call.url === customUrl)).toBe(true);
  expect((await request.get(lookup(custom))).status()).toBe(200);
  expect((await request.get(lookup(numbered))).status()).toBe(404);

  updateFixture({ readerFiles: { [numbered]: "pdf", [custom]: "pdf" } });
  await page.reload();
  await expectReader(page, "Resolution/2026/Scanned%20copy%20(1).pdf");
  await expectNoResolutionFooter(page);
  await expect(page.getByText("PDF not found", { exact: true })).toHaveCount(0);
  expect(applicationWrites()).toEqual([]);
});
