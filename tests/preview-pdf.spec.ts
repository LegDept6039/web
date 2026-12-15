import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const targetPath = "/legislative/resolutions/archive-resolution-117";
const unrelatedPath = "/legislative/resolutions/archive-resolution-118";
const testPdf = "https://test-archive.example.test/RN2212026.pdf";
const originalPdf = "https://records.example.test/original-221.pdf";
const statePath = "tmp/preview-pdf-state.json";
const pdf = readFileSync("public/documents/sample-legislative-document.pdf");

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test.beforeEach(() => {
  mkdirSync("tmp", { recursive: true });
  writeFileSync(statePath, "{}");
});

test("published target embeds a public PDF below details with a mobile new-tab link", async ({
  page,
  context,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const requests: Record<string, string>[] = [];
  await context.route(testPdf, async (route) => {
    requests.push(route.request().headers());
    await route.fulfill({
      status: 200,
      contentType: "application/pdf",
      headers: { "content-disposition": "inline; filename=RN2212026.pdf" },
      body: pdf,
    });
  });
  await page.goto(targetPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 221-2026",
  );
  await expect(page.getByRole("definition").first()).toHaveText(
    "October 19, 2026",
  );
  const frame = page.locator(".record-pdf-preview iframe");
  await expect(frame).toHaveAttribute("src", testPdf);
  await expect(frame).toHaveAttribute("title", "Resolution No. 221-2026 PDF");
  await frame.scrollIntoViewIfNeeded();
  await expect(frame).toBeVisible();
  const details = await page.getByRole("definition").last().boundingBox();
  const viewer = await frame.boundingBox();
  expect(viewer!.y).toBeGreaterThan(details!.y + details!.height);
  expect(viewer!.height).toBeGreaterThan(250);
  const open = page.getByRole("link", {
    name: "Open PDF in new tab",
    exact: true,
  });
  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute("href", testPdf);
  await expect(open).toHaveAttribute("target", "_blank");
  await open.focus();
  await expect(open).toBeFocused();
  const [pdfTab] = await Promise.all([
    page.waitForEvent("popup"),
    open.click(),
  ]);
  await expect(pdfTab).toHaveURL(testPdf);
  await pdfTab.close();
  await expect(
    page.getByRole("link", { name: "View PDF document" }),
  ).toHaveCount(0);
  await expect(page.locator(".record-attachment")).toHaveCount(0);
  await expect(open).toHaveCount(1);
  await expect(page.locator(".record-body")).toContainText(
    "Published text for the Preview PDF test",
  );
  await noOverflow(page);
  await frame.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  await page.screenshot({
    path: info.outputPath("preview-target-viewer.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);

  // Fresh browser context models a private window. This checks the local public
  // PDF fixture only; real tunnel access still requires a separate live check.
  const anonymous = await browser.newContext();
  const anonymousRequests: Record<string, string>[] = [];
  await anonymous.route(testPdf, async (route) => {
    anonymousRequests.push(route.request().headers());
    await route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: pdf,
    });
  });
  const direct = await anonymous.newPage();
  try {
    await direct.goto(testPdf, { waitUntil: "commit" });
  } catch (error) {
    if (!/download is starting/i.test(String(error))) throw error;
  }
  await expect.poll(() => anonymousRequests.length).toBeGreaterThan(0);
  for (const headers of [...requests, ...anonymousRequests]) {
    expect(headers.authorization).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
  }
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(await anonymous.cookies()).toEqual([]);
  await anonymous.close();
});

test("unrelated published record remains unchanged and an unpublished target is unavailable", async ({
  page,
}, info) => {
  await page.goto(unrelatedPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 232-2026",
  );
  await expect(page.locator(".record-pdf-preview")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute(
    "href",
    "https://records.example.test/resolution-232-2026.pdf",
  );
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("unrelated-resolution.png"),
    fullPage: true,
  });
  writeFileSync(
    statePath,
    JSON.stringify({
      records: { "archive-resolution-117": { published: false } },
    }),
  );
  try {
    await page.goto(targetPath);
    await expect(page.locator(".record-detail")).toHaveCount(0);
    await expect(page.locator(".record-pdf-preview")).toHaveCount(0);
    await expect(
      page.locator('meta[name="robots"][content*="noindex"]').first(),
    ).toBeAttached();
  } finally {
    writeFileSync(statePath, "{}");
  }
});

test("missing and invalid Preview variables preserve ordinary attachment behavior", async ({
  page,
}) => {
  for (const port of [3052, 3053]) {
    await page.goto(`http://127.0.0.1:${port}${targetPath}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Resolution No. 221-2026",
    );
    await expect(page.locator(".record-pdf-preview")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
    ).toHaveAttribute("href", originalPdf);
    await expect(page.locator("main")).not.toContainText(testPdf);
    await noOverflow(page);
  }
});

test("production hides the configured test viewer and preserves the original PDF", async ({
  page,
}, info) => {
  const response = await page.goto(`http://127.0.0.1:3054${targetPath}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 221-2026",
  );
  await expect(page.locator(".record-pdf-preview")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute("href", originalPdf);
  expect(await response!.text()).not.toContain(testPdf);
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("production-target-no-test-viewer.png"),
    fullPage: true,
  });
});
