import { test, expect, type Page } from "@playwright/test";

const office = "10000000-0000-4000-8000-000000000004";
const term = "20000000-0000-4000-8000-000000000001";

async function login(page: Page, user = "vmo") {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill(user);
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(admin|superadmin)$/);
}

test("every document type accepts named months and notifies about saved same-date sessions", async ({
  page,
}, info) => {
  await login(page);
  for (const type of [
    "ordinance",
    "resolution",
    "agenda",
    "minutes",
    "executive-order",
  ]) {
    await page.goto(`/admin/content/documents/new?office=${office}`);
    await page.getByLabel("Document type", { exact: true }).selectOption(type);
    const date = page.getByRole("textbox", { name: "Date", exact: true });
    const stored = page.locator(
      `input[name="${["ordinance", "resolution"].includes(type) ? "date_approved" : "date"}"]`,
    );
    await expect(date).toHaveAttribute("placeholder", "Month day, year");
    await date.fill("08/09/2025");
    await date.blur();
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await expect(stored).toHaveValue("");
    await date.fill("   ");
    expect(
      await date.evaluate((el: HTMLInputElement) => el.checkValidity()),
    ).toBe(false);
    await date.fill("February 29, 2025");
    expect(
      await date.evaluate((el: HTMLInputElement) => el.checkValidity()),
    ).toBe(false);
    await expect(stored).toHaveValue("");
    await date.fill("");
    expect(
      await date.evaluate((el: HTMLInputElement) => el.checkValidity()),
    ).toBe(false);
    await date.pressSequentially("aug 8, 2025");
    await date.blur();
    await expect(date).toHaveValue("August 8, 2025");
    await expect(date).not.toHaveAttribute("aria-invalid", "true");
    await expect(stored).toHaveValue("2025-08-08");
    expect(
      await date.evaluate((el: HTMLInputElement) => el.checkValidity()),
    ).toBe(true);
    await expect(
      page.getByRole("status", {
        name: "Assigned Legislative Term",
        exact: true,
      }),
    ).toHaveText("Current Council 2025-Current");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "6th Regular Session is already saved" }),
    ).toBeVisible();
    if (type !== "executive-order")
      await expect(
        page.getByRole("combobox", { name: "Session", exact: true }),
      ).toHaveValue("");
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("document-named-date.png"),
    fullPage: true,
  });
});

test("generic content dates normalize ISO pastes and clear validation on form reset", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/admin/content/news/new?office=${office}`);
  const date = page.getByLabel("Date", { exact: true });
  await date.fill("December");
  await date.blur();
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await date.evaluate((el: HTMLInputElement) => el.form!.reset());
  await expect(date).toHaveValue("");
  expect(
    await date.evaluate((el: HTMLInputElement) => el.validity.customError),
  ).toBe(false);
  await date.fill("2026-01-02");
  await date.blur();
  await expect(date).toHaveValue("January 2, 2026");
  await expect(page.locator('input[name="date"]')).toHaveValue("2026-01-02");
});

test("a named document date saves, displays and edits without changing its calendar day", async ({
  page,
}, info) => {
  await login(page);
  await page.goto(
    `/admin/content/documents/new?office=${office}&type=executive-order`,
  );
  const title = `Named date ${info.project.name}`;
  await page.getByLabel("Date", { exact: true }).fill("December 28, 2026");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page
    .getByLabel("Body", { exact: true })
    .fill("Date entry verification.");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("December 28, 2026");
  await row.getByRole("link", { name: "View", exact: true }).click();
  await expect(page.locator("main dl")).toContainText("December 28, 2026");
  await page.getByRole("link", { name: "Edit document", exact: true }).click();
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(
    "December 28, 2026",
  );
  await expect(page.locator('input[name="date"]')).toHaveValue("2026-12-28");
  await page.getByLabel("Date", { exact: true }).fill("January 2, 2027");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(row).toContainText("January 2, 2027");
});

test("bulk session date bounds and term dates use named months", async ({
  page,
}, info) => {
  await login(page);
  await page.goto(`/admin/content/sessions/bulk?office=${office}&term=${term}`);
  const date = page.getByLabel("Date", { exact: true });
  await date.fill("June 30, 2025");
  await date.blur();
  await expect(
    page.getByText("Enter July 1, 2025 or later.", { exact: true }),
  ).toBeVisible();
  await date.fill("July 1, 2025");
  expect(
    await date.evaluate((el: HTMLInputElement) => el.checkValidity()),
  ).toBe(true);
  const dates = await page.locator('input[name="sessions"]').inputValue();
  expect(JSON.parse(dates)[0].date).toBe("2025-07-01");
  await page.screenshot({
    path: info.outputPath("bulk-named-date.png"),
    fullPage: true,
  });
  await page.context().clearCookies();
  await login(page, "superadmin");
  await page.goto("/superadmin/legislative-terms");
  await page.getByLabel("Start Date", { exact: true }).fill("July 1, 2035");
  await page.getByLabel("End Date", { exact: true }).fill("June 30, 2038");
  await expect(page.locator('input[name="start_date"]')).toHaveValue(
    "2035-07-01",
  );
  await expect(page.locator('input[name="end_date"]')).toHaveValue(
    "2038-06-30",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("term-named-dates.png"),
    fullPage: true,
  });
});
