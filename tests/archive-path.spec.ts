import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const office = "10000000-0000-4000-8000-000000000004";
const statePath = "tmp/archive-path-fixture-state.json";
const pdf = readFileSync("public/documents/sample-legislative-document.pdf");
const canonical = "Resolution/2026/RN2322026.pdf";
const lookup = (path: string) =>
  `/api/archive/published?${new URLSearchParams({ path })}`;
const edit = (collection: string, id: string) =>
  `/admin/content/${collection}/edit/${id}?office=${office}`;
let resetToken: string;

function fixtureState(extra: Record<string, unknown> = {}) {
  writeFileSync(statePath, JSON.stringify({ reset: resetToken, ...extra }));
}
async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("vmo");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  // The URL can change before the login response and tab-session bootstrap
  // finish. Wait for authenticated content before a full-page navigation.
  await expect(
    page.getByRole("heading", { name: "Legislative dashboard", exact: true }),
  ).toBeVisible();
}
async function save(page: Page, collection: string) {
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/content/${collection}\\?`));
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function prepareScreenshot(page: Page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  // Keep the native PDF in view while returning focus to the page margin.
  await page.mouse.click(5, 5);
  await page.mouse.move(0, 0);
}

test.beforeEach(async ({ context }) => {
  mkdirSync("tmp", { recursive: true });
  resetToken = randomUUID();
  fixtureState();
  for (const host of [
    "test-archive.example.test",
    "changed-archive.example.test",
  ])
    await context.route(`https://${host}/**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/pdf", body: pdf }),
    );
});

test("staff filenames save canonical resolution/ordinance paths and preserve legacy attachments", async ({
  page,
}, info) => {
  await signIn(page);
  for (const [collection, id, folder, filename] of [
    [
      "resolutions",
      "motion-resolution-authored",
      "Resolution",
      "RN2212026.pdf",
    ],
    [
      "ordinances",
      "motion-ordinance-authored",
      "Ordinance",
      "Ordinance copy (1).PDF",
    ],
  ]) {
    await page.goto(edit(collection, id));
    const field = page.locator('input[name="archive_filename"]');
    await expect(field).toHaveValue("");
    await field.fill(filename);
    await field.evaluate((input) => {
      const form = (input as HTMLInputElement).form!;
      const forged = document.createElement("input");
      forged.type = "hidden";
      forged.name = "archive_path";
      forged.value = "Resolution/2025/Private.pdf";
      form.append(forged);
    });
    const path = `${folder}/2026/${filename}`;
    await expect(page.locator("main")).toContainText(path);
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`${collection}-archive-field.png`),
      fullPage: true,
    });
    await save(page, collection);
    await page.goto(edit(collection, id));
    await expect(field).toHaveValue(filename);
    await expect(
      page.getByRole("link", { name: "View current PDF", exact: true }),
    ).toHaveAttribute(
      "href",
      `https://legacy.example.test/${collection === "resolutions" ? "resolution" : "ordinance"}.pdf`,
    );
    const expected = `https://test-archive.example.test/office-public/${folder}/2026/${encodeURIComponent(filename)}`;
    const pdfResponse = page.waitForResponse(
      (response) =>
        response.url() === expected &&
        response.headers()["content-type"]?.includes("application/pdf"),
    );
    await page.goto(`/legislative/${collection}/${id}`);
    expect((await pdfResponse).status()).toBe(200);
    if (collection === "resolutions") {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Resolution No. 221-2026",
      );
      await expect(page.getByRole("definition").first()).toHaveText(
        "October 19, 2026",
      );
    }
    await expect(page.locator(".record-pdf-preview iframe")).toHaveAttribute(
      "src",
      expected,
    );
    await expect(
      page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
    ).toHaveAttribute("href", expected);
    if (collection === "resolutions") {
      await expect(page.locator(".record-attachment")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "View PDF document", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
      ).toHaveCount(1);
    } else {
      await expect(
        page.getByRole("link", { name: "View PDF document", exact: true }),
      ).toHaveAttribute("href", "https://legacy.example.test/ordinance.pdf");
    }
    await noOverflow(page);
    await page.locator(".record-pdf-preview iframe").scrollIntoViewIfNeeded();
    await page.waitForTimeout(750); // Allow Chrome's native PDF plugin to paint the visual artifact.
    await prepareScreenshot(page);
    await page.screenshot({
      path: info.outputPath(`${collection}-archive-filename.png`),
      fullPage: true,
    });
  }
});

test("invalid filenames are rejected, omitted filenames preserve paths, and blank filenames clear only archive paths", async ({
  page,
}) => {
  await signIn(page);
  const url = edit("resolutions", "motion-resolution-mass_motion");
  await page.goto(url);
  const field = page.locator('input[name="archive_filename"]');
  await expect(field).toHaveValue("RN2322026.pdf");
  await field.fill("../private.pdf");
  await field.evaluate((input) => {
    (input as HTMLInputElement).form!.noValidate = true;
  });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(/\/edit\/motion-resolution-mass_motion/);
  await expect(page.locator('main [role="alert"]').first()).toContainText(
    /archive|filename|file name|PDF|path/i,
  );
  await page.goto(url);
  await expect(field).toHaveValue("RN2322026.pdf");
  await field.evaluate((input) => input.remove());
  await save(page, "resolutions");
  await page.goto(url);
  await expect(field).toHaveValue("RN2322026.pdf");
  await field.fill("");
  await save(page, "resolutions");
  await page.goto(url);
  await expect(field).toHaveValue("");
  await page.goto("/legislative/resolutions/motion-resolution-mass_motion");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 232-2026",
  );
  await expect(page.getByRole("definition").first()).toHaveText(
    "November 9, 2026",
  );
  await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  await expect(page.getByText("PDF not found", { exact: true })).toBeVisible();
  await expect(page.locator(".record-attachment")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute("href", "https://legacy.example.test/resolution.pdf");
});

test("anonymous lookup is published-only and the same stored path follows a changed Preview base", async ({
  page,
  request,
}, info) => {
  for (const [port, base] of [
    [3061, "https://test-archive.example.test/office-public"],
    [3062, "https://changed-archive.example.test/second-root"],
  ] as const) {
    const result = await request.get(
      `http://127.0.0.1:${port}${lookup(canonical)}`,
    );
    expect(result.status()).toBe(200);
    expect(result.headers()["cache-control"]).toContain("no-store");
    expect(await result.json()).toEqual({ published: true, path: canonical });
    await page.goto(
      `http://127.0.0.1:${port}/legislative/resolutions/motion-resolution-mass_motion`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Resolution No. 232-2026",
    );
    await expect(page.getByRole("definition").first()).toHaveText(
      "November 9, 2026",
    );
    await expect(page.locator(".record-pdf-preview iframe")).toHaveAttribute(
      "src",
      `${base}/${canonical}`,
    );
    await expect(
      page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
    ).toHaveAttribute("href", `${base}/${canonical}`);
    await noOverflow(page);
  }
  for (const path of [
    "Resolution/2026/Private.pdf",
    "Resolution/2026/Executive.pdf",
    "Resolution/2025/WrongYear.pdf",
    "Resolution/2026/Unknown.pdf",
    "Resolution/2026/../Private.pdf",
    "Resolution/2026/a%2fb.pdf",
  ]) {
    const result = await request.get(lookup(path));
    expect(result.status(), path).toBe(404);
    expect(result.headers()["cache-control"]).toContain("no-store");
  }
  for (const query of [
    `${lookup(canonical)}&path=Resolution%2F2026%2FPrivate.pdf`,
    `${lookup(canonical)}&preview=1`,
  ])
    expect((await request.get(query)).status()).toBe(404);
  await page.locator(".record-pdf-preview iframe").scrollIntoViewIfNeeded();
  await page.waitForTimeout(750); // Native PDF paint for the comparison artifact.
  await prepareScreenshot(page);
  await page.screenshot({
    path: info.outputPath("changed-base-same-archive-path.png"),
    fullPage: true,
  });
  fixtureState({
    records: { "motion-resolution-mass_motion": { published: false } },
  });
  const unpublished = await request.get(lookup(canonical));
  expect(unpublished.status()).toBe(404);
  await page.goto("/legislative/resolutions/motion-resolution-mass_motion");
  await expect(page.locator(".record-detail")).toHaveCount(0);
});

test("configured production reads published archive PDFs without a duplicate attachment footer and fails closed on lookup errors", async ({
  page,
  request,
}, info) => {
  await page.goto(
    "http://127.0.0.1:3063/legislative/resolutions/motion-resolution-mass_motion",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Resolution No. 232-2026",
  );
  const expected = `https://test-archive.example.test/office-public/${canonical}`;
  await expect(page.locator(".record-pdf-preview iframe")).toHaveAttribute(
    "src",
    expected,
  );
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute("href", expected);
  await expect(
    page.getByRole("link", { name: "View PDF document", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".record-attachment")).toHaveCount(0);
  await expect(page.getByText("PDF not found", { exact: true })).toHaveCount(0);
  const productionLookup = await request.get(
    `http://127.0.0.1:3063${lookup(canonical)}`,
  );
  expect(productionLookup.status()).toBe(200);
  expect(productionLookup.headers()["cache-control"]).toContain("no-store");
  expect(await productionLookup.json()).toEqual({
    published: true,
    path: canonical,
  });
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("production-archive-enabled.png"),
    fullPage: true,
  });
  expect((await request.get(lookup(canonical))).status()).toBe(200);
  fixtureState({ lookupFailure: true });
  const failure = await request.get(lookup(canonical));
  expect(failure.status()).toBe(503);
  expect(failure.headers()["cache-control"]).toContain("no-store");
  const productionFailure = await request.get(
    `http://127.0.0.1:3063${lookup(canonical)}`,
  );
  expect(productionFailure.status()).toBe(503);
  expect(productionFailure.headers()["cache-control"]).toContain("no-store");
});
