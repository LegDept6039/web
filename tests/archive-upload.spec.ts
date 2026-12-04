import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const office = "10000000-0000-4000-8000-000000000004";
const resolution = "motion-resolution-authored";
const secondResolution = "motion-resolution-mass_motion";
const target = "Resolution/2026/RN2212026.pdf";
const oldUrl = "https://legacy.example.test/resolution.pdf";
const statePath = "tmp/archive-upload-fixture-state.json";
const outputPath = "tmp/archive-upload-fixture-output.json";
const edit = (id = resolution, collection = "resolutions") =>
  `/admin/content/${collection}/edit/${id}?office=${office}`;
const sample = readFileSync("public/documents/sample-legislative-document.pdf");

function setFixture(extra: Record<string, unknown> = {}) {
  writeFileSync(statePath, JSON.stringify({ reset: randomUUID(), ...extra }));
}
function writer() {
  return JSON.parse(readFileSync(outputPath, "utf8")) as {
    files: Record<string, { revision: string; bytes: string }>;
    calls: { method: string; path: string; target?: string }[];
    pending: {
      uploadId: string;
      path: string;
      activated: boolean;
      beforeRevision: string | null;
    }[];
  };
}
async function signIn(page: Page, username = "vmo") {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator(".admin-shell")).toBeVisible();
}
async function choosePdf(page: Page) {
  await page.getByLabel("PDF attachment", { exact: true }).setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: sample,
  });
}
async function checkExisting(page: Page) {
  await page
    .getByRole("button", {
      name: "Check for existing archive PDF",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Link existing archive PDF",
      exact: true,
    }),
  ).toBeVisible();
}
async function save(page: Page) {
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/content\/(resolutions|ordinances)\?/);
}
test.beforeEach(async ({ context }) => {
  mkdirSync("tmp", { recursive: true });
  setFixture();
  await context.route(
    "https://fixture.supabase.test/storage/v1/object/upload/sign/**",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      }),
  );
  await context.route("https://reader.example.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: sample,
    }),
  );
});

test("the existing picker derives one canonical name, preserves leading zeros and uploads on Save record", async ({
  page,
}, info) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await signIn(page);
  await page.goto(edit());
  expect(await page.content()).not.toContain(
    "fixture_archive_upload_token_1234567890",
  );
  await expect(page.locator('input[name="archive_filename"]')).toHaveCount(0);
  await choosePdf(page);
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    target,
  );
  await page.getByLabel("Document Number", { exact: true }).fill("00221-2026");
  const leadingZeros = "Resolution/2026/RN002212026.pdf";
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    leadingZeros,
  );
  await expect(page.locator('input[name="number"]')).toHaveCount(1);
  await expect(page.locator('input[name="year"]')).toHaveCount(1);
  await page.getByLabel("Document Number", { exact: true }).fill("221-2026");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("archive-destination-picker.png"),
    fullPage: true,
  });
  await save(page);
  expect(writer().files[target]).toBeTruthy();
  expect(
    writer().calls.some(
      (call) => call.method === "PUT" && call.target === target,
    ),
  ).toBe(true);
  await page.goto(edit());
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", oldUrl);
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${target}`,
  );
  await page.goto(`/legislative/resolutions/${resolution}`);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute("href", `https://reader.example.test/${target}`);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(pageErrors).toEqual([]);
});

test("an existing Synology PDF can be linked without selecting or uploading a file", async ({
  page,
}) => {
  setFixture({ records: { [secondResolution]: { archive_path: null } } });
  await signIn(page);
  await page.goto(edit(secondResolution));
  await checkExisting(page);
  await page
    .getByRole("button", { name: "Link existing archive PDF", exact: true })
    .click();
  await save(page);
  expect(writer().calls.some((call) => call.method === "PUT")).toBe(false);
  await page.goto(`/legislative/resolutions/${secondResolution}`);
  await expect(
    page.getByRole("link", { name: "Open PDF in new tab", exact: true }),
  ).toHaveAttribute(
    "href",
    "https://reader.example.test/Resolution/2026/RN2322026.pdf",
  );
});

test("ordinance uploads use the Ordinance folder and ON prefix", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(edit("motion-ordinance-authored", "ordinances"));
  await page.getByLabel("Document Number", { exact: true }).fill("003-2026");
  await choosePdf(page);
  const path = "Ordinance/2026/ON0032026.pdf";
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    path,
  );
  await save(page);
  expect(writer().files[path]).toBeTruthy();
});

test("a viewer cannot inspect archive PDFs even with enabled browser controls", async ({
  page,
}) => {
  await signIn(page, "viewer");
  await page.goto(edit());
  const check = page.getByRole("button", {
    name: "Check for existing archive PDF",
    exact: true,
  });
  await expect(check).toBeDisabled();
  await check.evaluate((button) => {
    button.closest("fieldset")!.disabled = false;
  });
  await check.click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "editing access",
  );
  expect(writer().calls).toEqual([]);
});

test("an unconfirmed database save retains the pending PDF backup and reports its recovery ID", async ({
  page,
}) => {
  setFixture({
    databaseUnavailable: true,
    files: { [target]: "original 221 PDF" },
    records: { [resolution]: { archive_path: target } },
  });
  await signIn(page);
  await page.goto(edit());
  const before = writer().files[target].revision;
  await choosePdf(page);
  await checkExisting(page);
  await page.getByRole("checkbox", { name: /I confirm replacing/ }).check();
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  const error = page.locator("main").getByRole("alert");
  await expect(error).toContainText("database save could not be confirmed");
  await expect(error).toContainText(/archive upload [a-f0-9-]{36} is pending/i);
  const state = writer();
  expect(
    state.calls.some((call) => /\/(rollback|finalize)$/.test(call.path)),
  ).toBe(false);
  expect(state.pending).toHaveLength(1);
  expect(state.pending[0]).toMatchObject({
    path: target,
    activated: true,
    beforeRevision: before,
  });
  await page.goto(edit());
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${target}`,
  );
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", oldUrl);
});

test("replacement requires a fresh confirmation for the chosen file and exact destination", async ({
  page,
}) => {
  setFixture({ files: { [target]: "original 221 PDF" } });
  await signIn(page);
  await page.goto(edit());
  await choosePdf(page);
  const before = writer().files[target].revision;
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "explicitly confirm replacement",
  );
  expect(writer().files[target].revision).toBe(before);
  await checkExisting(page);
  const confirmation = page.getByRole("checkbox", {
    name: /I confirm replacing/,
  });
  await confirmation.check();
  await page.getByLabel("Document Number", { exact: true }).fill("222-2026");
  await expect(confirmation).toHaveCount(0);
  await page.getByLabel("Document Number", { exact: true }).fill("221-2026");
  await checkExisting(page);
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await choosePdf(page);
  await expect(confirmation).toHaveCount(0);
  await checkExisting(page);
  await confirmation.check();
  await save(page);
  expect(writer().files[target].revision).not.toBe(before);
});

for (const fault of ["failStage", "failActivate", "databaseConflict"] as const)
  test(`${fault} preserves the previous attachment and Synology PDF bytes`, async ({
    page,
  }) => {
    setFixture({
      [fault]: true,
      files: { [target]: "original 221 PDF" },
      records: { [resolution]: { archive_path: target } },
    });
    await signIn(page);
    await page.goto(edit());
    const before = writer().files[target].bytes;
    await choosePdf(page);
    await checkExisting(page);
    await page.getByRole("checkbox", { name: /I confirm replacing/ }).check();
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator("main").getByRole("alert")).toBeVisible();
    expect(writer().files[target].bytes).toBe(before);
    await expect(
      page.getByText("Selected PDF: scan.pdf", { exact: true }),
    ).toBeVisible();
    await page.goto(edit());
    await expect(page.locator("main")).toContainText(
      `Current archive PDF: ${target}`,
    );
    await expect(
      page.getByRole("link", { name: "View current PDF", exact: true }),
    ).toHaveAttribute("href", oldUrl);
  });
