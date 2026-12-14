import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const statePath = "tmp/archive-upload-fixture-state.json";
const pdf = readFileSync("public/documents/sample-legislative-document.pdf");
const reader = "https://reader.example.test";
const sessionId = "archive-session-221";
const documents = [
  {
    kind: "agenda",
    id: "archive-agenda-221",
    title: "Agenda for the 64th Regular Session",
    path: "Agenda/2026/AGENDA19102026.pdf",
    legacy: "https://legacy.example.test/agenda.pdf",
  },
  {
    kind: "minutes",
    id: "archive-minutes-221",
    title: "Minutes of the 64th Regular Session",
    path: "Minutes/2026/MINUTE19102026.pdf",
    legacy: "https://legacy.example.test/minutes.pdf",
  },
] as const;
const detail = (id: string) => `/legislative/documents/${id}`;
const lookup = (path: string) =>
  `/api/archive/published?${new URLSearchParams({ path })}`;

function fixture(extra: Record<string, unknown> = {}) {
  writeFileSync(statePath, JSON.stringify({ reset: randomUUID(), ...extra }));
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test.beforeEach(async ({ context }) => {
  mkdirSync("tmp", { recursive: true });
  fixture();
  await context.route(`${reader}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "application/pdf", body: pdf }),
  );
});

for (const document of documents)
  test(`published ${document.kind} is readable anonymously with its embedded archive PDF and legacy link`, async ({
    page,
    context,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    expect(await context.cookies()).toEqual([]);
    const response = await page.goto(detail(document.id));
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(detail(document.id));
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toContainText(new RegExp(document.kind, "i"));
    const url = `${reader}/${document.path}`;
    const frame = page.locator(".record-pdf-preview iframe");
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute("src", url);
    await expect(frame).toHaveAttribute("title", `${document.title} PDF`);
    await expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    const open = page.getByRole("link", {
      name: "Open PDF in new tab",
      exact: true,
    });
    await expect(open).toBeVisible();
    await expect(open).toHaveAttribute("href", url);
    await expect(open).toHaveAttribute("target", "_blank");
    await expect(open).toHaveAttribute("rel", /noreferrer|noopener/);
    await expect(
      page.getByRole("link", { name: "View attachment", exact: true }),
    ).toHaveAttribute("href", document.legacy);
    const published = await context.request.get(lookup(document.path));
    expect(published.status()).toBe(200);
    expect(published.headers()["cache-control"]).toContain("no-store");
    expect(await published.json()).toEqual({
      published: true,
      path: document.path,
    });
    const box = await frame.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.width).toBeGreaterThan(250);
    expect(box!.width).toBeLessThanOrEqual(viewport.width);
    expect(box!.height).toBeLessThanOrEqual(viewport.height * 0.75 + 1);
    await noOverflow(page);
    await page.screenshot({
      path: info.outputPath(`public-${document.kind}-archive.png`),
      fullPage: true,
    });
    expect(errors).toEqual([]);
    expect(
      (await context.cookies()).filter((cookie) =>
        /auth|session/i.test(cookie.name),
      ),
    ).toEqual([]);
  });

test("session details keep legacy Agenda and Minutes attachments alongside archive PDF links", async ({
  page,
}, info) => {
  await page.goto(`/legislative/sessions/${sessionId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "64th Regular Session",
  );
  for (const document of documents) {
    const section = page.locator(`section#${document.kind}`);
    const record = section.locator("li").filter({
      has: page.locator(`a[href="${detail(document.id)}"]`),
    });
    await expect(record.getByRole("heading", { level: 3 })).toContainText(
      new RegExp(document.kind, "i"),
    );
    await expect(
      record.getByRole("link", { name: new RegExp(`^View ${document.kind}`) }),
    ).toHaveAttribute("href", detail(document.id));
    await expect(
      record.getByRole("link", { name: /^Open PDF/ }),
    ).toHaveAttribute("href", document.legacy);
    const archive = record.getByRole("link", { name: /^Open archive PDF/ });
    await expect(archive).toHaveAttribute("href", `${reader}/${document.path}`);
    await expect(archive).toHaveAttribute("target", "_blank");
    await expect(archive).toHaveAttribute("rel", /noreferrer|noopener/);
  }
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath("session-agenda-minutes-archive-links.png"),
    fullPage: true,
  });
});

test("missing paths retain usual attachments and unpublished, deleted or mismatched records do not expose archive PDFs", async ({
  page,
  request,
}) => {
  const agenda = documents[0];
  fixture({ records: { [agenda.id]: { archive_path: null } } });
  await page.goto(detail(agenda.id));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /agenda/i,
  );
  await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "View attachment", exact: true }),
  ).toHaveAttribute("href", agenda.legacy);
  expect((await request.get(lookup(agenda.path))).status()).toBe(404);

  for (const patch of [
    { published: false },
    { deleted_at: "2026-12-04T00:00:00.000Z" },
    { content_scope: "executive" },
  ]) {
    fixture({ records: { [agenda.id]: patch } });
    expect((await request.get(lookup(agenda.path))).status()).toBe(404);
    await page.goto(detail(agenda.id));
    await expect(
      page.getByText("The page or record you requested could not be found."),
    ).toBeVisible();
    await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
  }
  for (const patch of [
    { document_type: "executive-order" },
    { date: "2027-10-19" },
  ]) {
    fixture({ records: { [agenda.id]: patch } });
    const result = await request.get(lookup(agenda.path));
    expect(result.status()).toBe(404);
    expect(result.headers()["cache-control"]).toContain("no-store");
    await page.goto(detail(agenda.id));
    await expect(page.locator(".record-pdf-preview iframe")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "View attachment", exact: true }),
    ).toHaveAttribute("href", agenda.legacy);
  }
});
