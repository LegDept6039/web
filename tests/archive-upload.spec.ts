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
    saved: {
      id: string;
      number?: string;
      year?: number;
      archive_path?: string | null;
    }[];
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
  await expect(page.getByText(/^Existing archive PDF found\./)).toBeVisible();
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    /^(ready|confirmation)$/,
  );
}
async function archiveReady(page: Page) {
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    "ready",
  );
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeEnabled();
}
function mutations() {
  return writer().calls.filter((call) => call.method !== "GET");
}
function inspectionCount(path: string) {
  return writer().calls.filter(
    (call) => call.path === "/v1/files" && call.target === path,
  ).length;
}
function inspectionGate() {
  const path = `tmp/archive-inspection-${randomUUID()}.ready`;
  return { path, release: () => writeFileSync(path, "ready") };
}
async function save(page: Page) {
  await archiveReady(page);
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(
    /\/admin\/content\/(resolutions|ordinances|documents)\?/,
  );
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
  await expect(page.getByLabel("Document Number", { exact: true })).toHaveValue(
    "221",
  );
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue("2026");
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
}, info) => {
  setFixture({ records: { [secondResolution]: { archive_path: null } } });
  await signIn(page);
  await page.goto(edit(secondResolution));
  await checkExisting(page);
  await expect(
    page.getByRole("button", { name: /Check for existing|Link existing/ }),
  ).toHaveCount(0);
  await page
    .getByLabel("Destination PDF", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.getByLabel("Document Number", { exact: true }).blur();
  mkdirSync("outputs/archive-auto-check-20261209", { recursive: true });
  await page.screenshot({
    path: `outputs/archive-auto-check-20261209/existing-pdf-${info.project.name}.png`,
    fullPage: true,
  });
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

test("a viewer does not inspect archive PDFs or receive editing controls", async ({
  page,
}) => {
  await signIn(page, "viewer");
  await page.goto(edit());
  await expect(
    page.getByLabel("PDF attachment", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Check for existing|Link existing/ }),
  ).toHaveCount(0);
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
  await checkExisting(page);
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  expect(writer().files[target].revision).toBe(before);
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
  await checkExisting(page);
  await expect(confirmation).not.toBeChecked();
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

test("Minutes use the existing date once and reset replacement approval when the date changes", async ({
  page,
}) => {
  const id = "archive-minutes-221";
  const path = "Minutes/2026/MINUTE19102026.pdf";
  await signIn(page);
  await page.goto(edit(id, "documents"));
  await expect(page.locator('input[name="number"]')).toHaveCount(0);
  await expect(page.locator('input[name="year"]')).toHaveCount(0);
  await expect(page.locator('input[name="date"]')).toHaveCount(1);
  const before = writer().files[path].revision;
  await choosePdf(page);
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    path,
  );
  await checkExisting(page);
  const confirmation = page.getByRole("checkbox", {
    name: /I confirm replacing/,
  });
  await confirmation.check();
  await page.getByLabel("Date", { exact: true }).fill("2026-11-09");
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    "Minutes/2026/MINUTE09112026.pdf",
  );
  await expect(confirmation).toHaveCount(0);
  await page.getByLabel("Date", { exact: true }).fill("2026-10-19");
  await checkExisting(page);
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await save(page);
  expect(writer().files[path].revision).not.toBe(before);
  expect(
    writer().calls.some(
      (call) => call.method === "PUT" && call.target === path,
    ),
  ).toBe(true);
  expect(writer().calls.some((call) => call.path.endsWith("/finalize"))).toBe(
    true,
  );
  expect(writer().pending).toEqual([]);
  await page.goto(edit(id, "documents"));
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${path}`,
  );
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", "https://legacy.example.test/minutes.pdf");
});

test("Agenda can link the date-derived existing file without uploading or replacing its old URL", async ({
  page,
}) => {
  const id = "archive-agenda-221";
  const path = "Agenda/2026/AGENDA19102026.pdf";
  setFixture({ records: { [id]: { archive_path: null } } });
  await signIn(page);
  await page.goto(edit(id, "documents"));
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    path,
  );
  await checkExisting(page);
  await save(page);
  expect(writer().calls.some((call) => call.method === "PUT")).toBe(false);
  await page.goto(edit(id, "documents"));
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${path}`,
  );
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", "https://legacy.example.test/agenda.pdf");
});

test("an unchanged-date legacy Minutes filename survives edits and a corrected date needs an explicit new attachment", async ({
  page,
}) => {
  const id = "archive-minutes-221";
  const path = "Minutes/2026/64th Regular Session.pdf";
  setFixture({ records: { [id]: { archive_path: path } } });
  await signIn(page);
  await page.goto(edit(id, "documents"));
  await page
    .getByLabel("Title", { exact: true })
    .fill("Corrected minutes title");
  await page
    .getByRole("checkbox", { name: "Keep current attachment", exact: true })
    .check();
  await save(page);
  expect(mutations()).toEqual([]);
  await page.goto(edit(id, "documents"));
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${path}`,
  );
  await page.getByLabel("Date", { exact: true }).fill("2026-11-09");
  await page
    .getByRole("checkbox", { name: "Keep current attachment", exact: true })
    .check();
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Select or link the PDF for the corrected date",
  );
  expect(mutations()).toEqual([]);
});

test("a date-based binding owned by another record cannot be inspected, linked or replaced", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(edit("archive-minutes-collision", "documents"));
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "belongs to another record",
  );
  expect(writer().calls).toEqual([]);
  await choosePdf(page);
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "belongs to another record",
  );
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  expect(writer().calls).toEqual([]);
});

test("a concurrent date-path save conflict rolls back replacement bytes and preserves the previous Minutes attachment", async ({
  page,
}) => {
  const id = "archive-minutes-221";
  const path = "Minutes/2026/MINUTE19102026.pdf";
  setFixture({ databasePathCollision: true });
  await signIn(page);
  await page.goto(edit(id, "documents"));
  const before = writer().files[path].bytes;
  await choosePdf(page);
  await checkExisting(page);
  await page.getByRole("checkbox", { name: /I confirm replacing/ }).check();
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "just linked to another record",
  );
  expect(writer().files[path].bytes).toBe(before);
  expect(writer().calls.some((call) => call.path.endsWith("/rollback"))).toBe(
    true,
  );
  await page.goto(edit(id, "documents"));
  await expect(page.locator("main")).toContainText(
    `Current archive PDF: ${path}`,
  );
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", "https://legacy.example.test/minutes.pdf");
});

test("soft-deleted Minutes cannot inspect or save to the writer from an already-open form", async ({
  page,
}) => {
  const id = "archive-minutes-221";
  await signIn(page);
  await page.goto(edit(id, "documents"));
  await archiveReady(page);
  setFixture({ records: { [id]: { deleted_at: "2026-12-04T00:00:00Z" } } });
  await choosePdf(page);
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "unavailable",
  );
  expect(writer().calls).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  expect(writer().calls).toEqual([]);
});

test("Executive Orders retain their existing picker without archive writer controls", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(edit("archive-executive-order", "documents"));
  await expect(
    page.getByLabel("PDF attachment", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator('input[name="archive_operation"]')).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", "https://legacy.example.test/executive-order.pdf");
  expect(writer().calls).toEqual([]);
});

test("a viewer does not automatically inspect Minutes or receive editing controls", async ({
  page,
}) => {
  await signIn(page, "viewer");
  await page.goto(edit("archive-minutes-221", "documents"));
  await expect(
    page.getByLabel("PDF attachment", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toHaveCount(0);
  expect(writer().calls).toEqual([]);
});

test("an already attached canonical PDF remains unchanged during a metadata edit", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(edit(secondResolution));
  await archiveReady(page);
  await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
    "keep",
  );
  const inspected = inspectionCount("Resolution/2026/RN2322026.pdf");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Corrected resolution title");
  await save(page);
  expect(inspectionCount("Resolution/2026/RN2322026.pdf")).toBe(inspected);
  expect(mutations()).toEqual([]);
  expect(
    writer().saved.find((row) => row.id === secondResolution),
  ).toMatchObject({
    number: "232-2026",
    year: 2026,
  });
  await page.goto(edit(secondResolution));
  await expect(page.locator("main")).toContainText(
    "Current archive PDF: Resolution/2026/RN2322026.pdf",
  );
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", oldUrl);
});

test("typing an equivalent number with its year keeps the same checked destination saveable", async ({
  page,
}) => {
  setFixture({ files: { [target]: "original 221 PDF" } });
  await signIn(page);
  await page.goto(edit());
  await archiveReady(page);
  await expect(page.getByLabel("Document Number", { exact: true })).toHaveValue(
    "221",
  );
  await page.getByLabel("Document Number", { exact: true }).fill("221-2026");
  await archiveReady(page);
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    target,
  );
  await expect(page.locator('input[name="archive_checked_path"]')).toHaveValue(
    target,
  );
  await save(page);
  expect(writer().saved.find((row) => row.id === resolution)).toMatchObject({
    number: "221-2026",
    year: 2026,
    archive_path: target,
  });
  expect(mutations()).toEqual([]);
});

test("a delayed result for the previous number cannot link a stale PDF or enable Save", async ({
  page,
}) => {
  const nextPath = "Resolution/2026/RN2222026.pdf";
  const oldGate = inspectionGate();
  const nextGate = inspectionGate();
  setFixture({
    files: { [target]: "original 221 PDF", [nextPath]: "original 222 PDF" },
    inspections: {
      [target]: [{ gate: oldGate.path }],
      [nextPath]: [{ gate: nextGate.path }],
    },
  });
  try {
    await signIn(page);
    await page.goto(edit());
    await expect.poll(() => inspectionCount(target)).toBe(1);
    await page.getByLabel("Document Number", { exact: true }).fill("222");
    await expect(
      page.getByLabel("Destination PDF", { exact: true }),
    ).toHaveText(nextPath);
    await expect(
      page.getByRole("button", { name: "Save record", exact: true }),
    ).toBeDisabled();
    oldGate.release();
    await expect.poll(() => inspectionCount(nextPath)).toBe(1);
    await expect(
      page.locator('input[name="archive_check_status"]'),
    ).toHaveValue("checking");
    await expect(
      page.locator('input[name="archive_checked_path"]'),
    ).toHaveValue("");
    await expect(
      page.locator('input[name="archive_replace_revision"]'),
    ).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Save record", exact: true }),
    ).toBeDisabled();
    nextGate.release();
    await archiveReady(page);
    await expect(
      page.locator('input[name="archive_checked_path"]'),
    ).toHaveValue(nextPath);
    await save(page);
    expect(mutations()).toEqual([]);
    await page.goto(edit());
    await expect(page.locator("main")).toContainText(
      `Current archive PDF: ${nextPath}`,
    );
  } finally {
    oldGate.release();
    nextGate.release();
  }
});

test("an automatic check error blocks upload until Retry succeeds", async ({
  page,
}) => {
  setFixture({
    inspections: { [target]: [{ status: 503 }, { status: 503 }, {}] },
  });
  await signIn(page);
  await page.goto(edit());
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    "error",
  );
  await choosePdf(page);
  await expect.poll(() => inspectionCount(target)).toBe(2);
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    "error",
  );
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
    "keep",
  );
  expect(mutations()).toEqual([]);
  await page
    .getByRole("button", { name: "Retry archive check", exact: true })
    .click();
  await archiveReady(page);
  await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
    "upload",
  );
  await save(page);
  expect(writer().files[target]).toBeTruthy();
});

test("keeping the current attachment during an archive outage saves metadata without writer mutations", async ({
  page,
}) => {
  setFixture({ inspections: { [target]: [{ status: 503 }] } });
  await signIn(page);
  await page.goto(edit());
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    "error",
  );
  await page
    .getByRole("checkbox", { name: "Keep current attachment", exact: true })
    .check();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Corrected title while archive is offline");
  await save(page);
  expect(mutations()).toEqual([]);
  await page.goto(edit());
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", oldUrl);
  await expect(page.locator("main")).not.toContainText("Current archive PDF:");
});

test("changing the year or selected file resets replacement confirmation", async ({
  page,
}) => {
  const nextPath = "Resolution/2025/RN2212025.pdf";
  setFixture({
    files: { [target]: "original 221 PDF", [nextPath]: "original 2025 PDF" },
  });
  await signIn(page);
  await page.goto(edit());
  await choosePdf(page);
  await checkExisting(page);
  const confirmation = page.getByRole("checkbox", {
    name: /I confirm replacing/,
  });
  await confirmation.check();
  await page.getByLabel("Year", { exact: true }).fill("2025");
  await expect(page.getByLabel("Destination PDF", { exact: true })).toHaveText(
    nextPath,
  );
  await checkExisting(page);
  await expect(confirmation).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  await confirmation.check();
  await page.getByLabel("PDF attachment", { exact: true }).setInputFiles({
    name: "corrected.pdf",
    mimeType: "application/pdf",
    buffer: sample,
  });
  await checkExisting(page);
  await expect(confirmation).not.toBeChecked();
  await expect(
    page.locator('input[name="archive_replace_revision"]'),
  ).toHaveValue("");
  expect(mutations()).toEqual([]);
});

test("removing the selected PDF ignores its delayed check and uses the existing file on Save", async ({
  page,
}) => {
  const uploadGate = inspectionGate();
  const removeGate = inspectionGate();
  setFixture({
    files: { [target]: "original 221 PDF" },
    inspections: {
      [target]: [{}, { gate: uploadGate.path }, { gate: removeGate.path }],
    },
  });
  try {
    await signIn(page);
    await page.goto(edit());
    await archiveReady(page);
    const before = writer().files[target].revision;
    await choosePdf(page);
    await expect.poll(() => inspectionCount(target)).toBe(2);
    await page
      .getByRole("button", { name: "Remove selected PDF", exact: true })
      .click();
    uploadGate.release();
    await expect.poll(() => inspectionCount(target)).toBe(3);
    await expect(
      page.locator('input[name="archive_check_status"]'),
    ).toHaveValue("checking");
    await expect(
      page.locator('input[name="archive_checked_path"]'),
    ).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Save record", exact: true }),
    ).toBeDisabled();
    removeGate.release();
    await archiveReady(page);
    await expect(
      page.getByText("Selected PDF: scan.pdf", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", { name: /I confirm replacing/ }),
    ).toHaveCount(0);
    await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
      "link",
    );
    await expect(
      page.locator('input[name="archive_replace_revision"]'),
    ).toHaveValue("");
    await save(page);
    expect(mutations()).toEqual([]);
    expect(writer().files[target].revision).toBe(before);
    await page.goto(edit());
    await expect(page.locator("main")).toContainText(
      `Current archive PDF: ${target}`,
    );
  } finally {
    uploadGate.release();
    removeGate.release();
  }
});

test("the server refuses a viewer replaying an editor's automatic inspection", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const requestPromise = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      Boolean(request.headers()["next-action"]) &&
      Boolean(request.postData()?.includes(resolution)) &&
      Boolean(request.postData()?.includes("collection")) &&
      new URL(request.url()).pathname.endsWith(`/edit/${resolution}`),
  );
  await page.goto(edit());
  const inspection = await requestPromise;
  await archiveReady(page);
  const before = writer().calls.length;
  const viewerContext = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  try {
    const viewerPage = await viewerContext.newPage();
    await signIn(viewerPage, "viewer");
    // Browser fetch uses the viewer tab's real session, including secure staff
    // cookies accepted by Chrome on this production-mode HTTP loopback fixture.
    const response = await viewerPage.evaluate(
      async ({ url, headers, body }) => {
        const result = await fetch(url, {
          method: "POST",
          headers,
          body,
          credentials: "same-origin",
        });
        return result.text();
      },
      {
        url: inspection.url(),
        headers: {
          "Content-Type": inspection.headers()["content-type"],
          "Next-Action": inspection.headers()["next-action"],
        },
        body: inspection.postData()!,
      },
    );
    expect(response).toContain("editing access");
    expect(writer().calls).toHaveLength(before);
  } finally {
    await viewerContext.close();
  }
});

test("opening Agenda while a Minutes check is pending discards the earlier result", async ({
  page,
}) => {
  const minutes = "Minutes/2026/MINUTE26102026.pdf";
  const agenda = "Agenda/2026/AGENDA26102026.pdf";
  const oldGate = inspectionGate();
  const nextGate = inspectionGate();
  setFixture({
    files: { [minutes]: "minutes PDF", [agenda]: "agenda PDF" },
    inspections: {
      [minutes]: [{ gate: oldGate.path }],
      [agenda]: [{ gate: nextGate.path }],
    },
  });
  try {
    await signIn(page);
    await page.goto(
      `/admin/content/documents/new?office=${office}&type=minutes`,
    );
    await page.getByLabel("Date", { exact: true }).fill("2026-10-26");
    await expect.poll(() => inspectionCount(minutes)).toBe(1);
    await page.goto(
      `/admin/content/documents/new?office=${office}&type=agenda`,
    );
    await page.getByLabel("Date", { exact: true }).fill("2026-10-26");
    await expect(
      page.getByLabel("Destination PDF", { exact: true }),
    ).toHaveText(agenda);
    oldGate.release();
    await expect.poll(() => inspectionCount(agenda)).toBe(1);
    await expect(
      page.locator('input[name="archive_checked_path"]'),
    ).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Save record", exact: true }),
    ).toBeDisabled();
    nextGate.release();
    await archiveReady(page);
    await expect(
      page.locator('input[name="archive_checked_path"]'),
    ).toHaveValue(agenda);
    expect(mutations()).toEqual([]);
  } finally {
    oldGate.release();
    nextGate.release();
  }
});

test("a legacy number without an attachment can explicitly save without an archive PDF", async ({
  page,
}) => {
  setFixture({
    records: {
      [resolution]: {
        number: "AO #2-2026",
        pdf_url: null,
        archive_path: null,
      },
    },
  });
  await signIn(page);
  await page.goto(edit());
  await expect(page.locator('input[name="archive_check_status"]')).toHaveValue(
    "invalid",
  );
  await expect(
    page.getByRole("button", { name: "Save record", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("checkbox", { name: "Save without an archive PDF", exact: true })
    .check();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Corrected legacy-number title");
  await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
    "keep",
  );
  await expect(page.locator('input[name="archive_checked_path"]')).toHaveValue(
    "",
  );
  await save(page);
  expect(writer().saved.find((row) => row.id === resolution)).toMatchObject({
    number: "AO #2-2026",
    year: 2026,
  });
  expect(writer().calls).toEqual([]);
  await page.goto(edit());
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Current archive PDF:");
});

test("an explicit Keep current attachment choice survives a failed Save and automatic recheck", async ({
  page,
}) => {
  setFixture({
    databaseConflictOnce: true,
    files: { [target]: "alternative canonical PDF" },
  });
  await signIn(page);
  await page.goto(edit());
  await archiveReady(page);
  const before = writer().files[target].revision;
  const keep = page.getByRole("checkbox", {
    name: "Keep current attachment",
    exact: true,
  });
  await keep.check();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Corrected title with original PDF");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    /changed|no longer exists/,
  );
  await expect.poll(() => inspectionCount(target)).toBe(2);
  await expect(keep).toBeChecked();
  await archiveReady(page);
  await expect(page.locator('input[name="archive_operation"]')).toHaveValue(
    "keep",
  );
  await expect(page.locator('input[name="archive_checked_path"]')).toHaveValue(
    "",
  );
  await save(page);
  expect(mutations()).toEqual([]);
  expect(writer().files[target].revision).toBe(before);
  expect(
    writer().saved.find((row) => row.id === resolution)?.archive_path,
  ).not.toBe(target);
  await page.goto(edit());
  await expect(
    page.getByRole("link", { name: "View current PDF", exact: true }),
  ).toHaveAttribute("href", oldUrl);
  await expect(page.locator("main")).not.toContainText("Current archive PDF:");
});
