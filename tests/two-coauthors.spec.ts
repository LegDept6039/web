import { test, expect, type Page } from "@playwright/test";
import { parseDocumentCsv } from "../lib/legislative/document-csv";

const office = "10000000-0000-4000-8000-000000000004";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("vmo");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function exportedRecord(page: Page, kind: string, title: string) {
  const result = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return { status: response.status, text: await response.text() };
  }, `/admin/document-transfer/export?office=${office}&type=${kind}`);
  expect(result.status).toBe(200);
  const row = parseDocumentCsv(result.text).find((row) => row.title === title);
  expect(row).toBeDefined();
  return row!;
}

async function save(page: Page, collection: string) {
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/content/${collection}\\?`));
  await expect(
    page.getByRole("status").filter({ hasText: "Record saved successfully." }),
  ).toBeVisible();
}

for (const kind of ["ordinance", "resolution"] as const) {
  const collection = kind === "ordinance" ? "ordinances" : "resolutions";
  test(`${kind} saves two distinct co-authors and preserves them through editing and public display`, async ({
    page,
  }, info) => {
    const title = `Two co-authors ${kind} ${info.project.name}`;
    await signIn(page);
    await page.goto(`/admin/content/${collection}/new?office=${office}`);
    await page.getByLabel("Date", { exact: true }).fill("2026-11-18");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page
      .getByLabel("Document Number", { exact: true })
      .fill(`TWO-${info.project.name}`);
    await page.getByLabel("Year", { exact: true }).fill("2026");
    await page
      .getByLabel("Category", { exact: true })
      .selectOption("motion-committee");
    await page
      .getByLabel("Body", { exact: true })
      .fill("Complete measure with two co-authors.");

    const author = page.getByLabel("Author", { exact: true });
    const first = page.getByLabel("Co-author", { exact: true });
    const second = page.getByLabel("Second co-author", { exact: true });
    await author.selectOption("motion-member-1");
    await expect(
      first.locator('option[value="motion-member-1"]'),
    ).toHaveJSProperty("disabled", true);
    await expect(
      second.locator('option[value="motion-member-3"]'),
    ).toHaveJSProperty("disabled", true);
    await first.selectOption("motion-member-2");
    await expect(
      second.locator('option[value="motion-member-1"]'),
    ).toHaveJSProperty("disabled", true);
    await expect(
      second.locator('option[value="motion-member-2"]'),
    ).toHaveJSProperty("disabled", true);
    await second.selectOption("motion-member-3");
    await expect(author).not.toContainText("Vice Mayor Test");
    await expect(second).not.toContainText("Previous Member");

    // Changing term clears every slot rather than retaining hidden references.
    await page.getByLabel("Date", { exact: true }).fill("2024-11-18");
    await expect(author).toHaveValue("");
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    await page.getByLabel("Date", { exact: true }).fill("2026-11-18");
    await expect(second).toHaveValue("");
    await author.selectOption("motion-member-1");
    await first.selectOption("motion-member-2");
    await second.selectOption("motion-member-3");
    await page
      .getByLabel("Category", { exact: true })
      .selectOption("motion-committee");
    await page
      .getByRole("combobox", { name: "Session", exact: true })
      .selectOption("motion-session");
    await save(page, collection);

    const record = await exportedRecord(page, kind, title);
    expect(record).toMatchObject({
      author_id: "motion-member-1",
      co_author_id: "motion-member-2",
      co_author_2_id: "motion-member-3",
    });
    await page.goto(
      `/admin/content/${collection}/edit/${record.id}?office=${office}`,
    );
    await expect(author).toHaveValue("motion-member-1");
    await expect(first).toHaveValue("motion-member-2");
    await expect(second).toHaveValue("motion-member-3");
    await page.reload();
    await expect(second).toHaveValue("motion-member-3");
    await page.screenshot({
      path: info.outputPath(`${kind}-two-coauthors-form.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await page.goto(
      `/admin/content/${collection}/view/${record.id}?office=${office}`,
    );
    await expect(
      page.locator("main dd").filter({ hasText: /^Motion Member B$/ }),
    ).toHaveCount(1);
    await expect(
      page.locator("main dd").filter({ hasText: /^Motion Member C$/ }),
    ).toHaveCount(1);
    await page.goto(`/legislative/${collection}/${record.id}`);
    await expect(
      page.locator("main dd").filter({ hasText: /^Motion Member B$/ }),
    ).toHaveCount(1);
    await expect(
      page.locator("main dd").filter({ hasText: /^Motion Member C$/ }),
    ).toHaveCount(1);
    await expect(
      page.locator("main dt").filter({ hasText: /^Second co-author$/ }),
    ).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath(`${kind}-two-coauthors-public.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.goto(`/legislative/${collection}`);
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toContainText(
      "Co-authors: Motion Member B; Motion Member C",
    );
    await page.goto("/legislative/sessions/motion-session");
    await expect(
      page.getByRole("row").filter({ hasText: title }),
    ).toContainText("Co-authors: Motion Member B; Motion Member C");

    // Removing the first co-author clears the dependent second slot explicitly.
    await page.goto(
      `/admin/content/${collection}/edit/${record.id}?office=${office}`,
    );
    await first.selectOption("");
    await expect(second).toHaveValue("");
    await save(page, collection);
    expect(await exportedRecord(page, kind, title)).toMatchObject({
      co_author_id: "",
      co_author_2_id: "",
    });

    // Existing records with one co-author retain that attribution when saved.
    await page.goto(
      `/admin/content/${collection}/edit/motion-${kind}-authored?office=${office}`,
    );
    await expect(first).toHaveValue("motion-member-2");
    await expect(second).toHaveValue("");
    await save(page, collection);
    await page.goto(`/legislative/${collection}/motion-${kind}-authored`);
    await expect(
      page.locator("main dd").filter({ hasText: /^Motion Member B$/ }),
    ).toHaveCount(1);
    await expect(
      page.locator("main dt").filter({ hasText: /^Second co-author$/ }),
    ).toHaveCount(0);

    // Switching approval mode clears both co-authors, including an unsaved slot.
    await page.goto(
      `/admin/content/${collection}/edit/${record.id}?office=${office}`,
    );
    await first.selectOption("motion-member-2");
    await second.selectOption("motion-member-3");
    await page
      .getByLabel("Approval method", { exact: true })
      .selectOption("mass_motion");
    await expect(second).toHaveCount(0);
    await page
      .getByLabel("Approval method", { exact: true })
      .selectOption("authored");
    await expect(author).toHaveValue("");
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    await page
      .getByLabel("Approval method", { exact: true })
      .selectOption("mass_motion");
    await save(page, collection);
    expect(await exportedRecord(page, kind, title)).toMatchObject({
      approval_mode: "mass_motion",
      author_id: "",
      co_author_id: "",
      co_author_2_id: "",
    });
    await page.goto(`/legislative/${collection}/${record.id}`);
    await expect(page.locator("main")).toContainText("Mass motion");
    await expect(
      page
        .locator("main dt")
        .filter({ hasText: /^Author$|^Co-author$|^Second co-author$/ }),
    ).toHaveCount(0);
  });
}
