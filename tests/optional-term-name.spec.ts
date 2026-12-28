import { test, expect } from "@playwright/test";
import { formatDateInput } from "../lib/admin/date-input";

const current = "20000000-0000-4000-8000-000000000001";

test("optional term names save and clear while required dates supply public labels", async ({
  page,
}, info) => {
  const start = info.project.name === "mobile" ? "2041-07-01" : "2038-07-01";
  const end = info.project.name === "mobile" ? "2044-06-30" : "2041-06-30";
  const years = `${start.slice(0, 4)}-${end.slice(0, 4)}`;

  await page.goto("/legislative/sessions");
  const selector = page.getByLabel("Legislative Term", { exact: true });
  await expect(selector).toHaveValue(current);
  await expect(selector.locator("option:checked")).toHaveText("2025-Current");

  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("superadmin");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/superadmin$/);
  await page.goto("/superadmin/legislative-terms");

  const name = page.getByLabel("Term Name", { exact: true });
  const startDate = page.getByLabel("Start Date", { exact: true });
  const endDate = page.getByLabel("End Date", { exact: true });
  const save = page.getByRole("button", { name: "Save term", exact: true });
  await expect(name).not.toHaveAttribute("required", "");
  await expect(startDate).toHaveAttribute("required", "");
  await expect(endDate).toHaveAttribute("required", "");

  // Each missing date blocks submission even though the name may be blank.
  await endDate.fill(end);
  await save.click();
  expect(
    await startDate.evaluate(
      (input) => (input as HTMLInputElement).validity.valueMissing,
    ),
  ).toBe(true);
  await expect(page).toHaveURL(/\/superadmin\/legislative-terms$/);
  await expect(
    page.getByRole("status").filter({ hasText: "Term saved" }),
  ).toHaveCount(0);
  await startDate.fill(start);
  await endDate.fill("");
  await save.click();
  expect(
    await endDate.evaluate(
      (input) => (input as HTMLInputElement).validity.valueMissing,
    ),
  ).toBe(true);
  await expect(page).toHaveURL(/\/superadmin\/legislative-terms$/);
  await endDate.fill(end);
  await expect(name).toHaveValue("");
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Term saved.");

  const table = page.locator("main table");
  let row = table
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", {
        name: formatDateInput(start),
        exact: true,
      }),
    });
  await expect(row.getByRole("cell").first()).toHaveText(years);
  await expect(row).toContainText("Upcoming");
  const editHref = await row
    .getByRole("link", { name: "Edit", exact: true })
    .getAttribute("href");
  expect(editHref).toBeTruthy();
  const editUrl = new URL(editHref!, page.url());
  const id = editUrl.searchParams.get("edit");
  expect(id).toBeTruthy();

  await page.goto(editUrl.href);
  await expect(name).toHaveValue("");
  await expect(startDate).toHaveValue(formatDateInput(start));
  await expect(endDate).toHaveValue(formatDateInput(end));
  await page.reload();
  await expect(name).toHaveValue("");
  const councilName = `Optional Council ${info.project.name}`;
  await name.fill(councilName);
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Term saved.");
  row = table
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", {
        name: formatDateInput(start),
        exact: true,
      }),
    });
  await expect(row.getByRole("cell").first()).toHaveText(
    `${councilName} ${years}`,
  );
  await row.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.locator('input[name="id"]')).toHaveValue(id!);
  await name.fill("");
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Term saved.");
  row = table
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", {
        name: formatDateInput(start),
        exact: true,
      }),
    });
  await expect(row.getByRole("cell").first()).toHaveText(years);
  await row.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page).toHaveURL(editUrl.href);
  await expect(page.locator('input[name="id"]')).toHaveValue(id!);
  await page.reload();
  await expect(page.locator('input[name="id"]')).toHaveValue(id!);
  await expect(name).toHaveValue("");
  await expect(startDate).toHaveValue(formatDateInput(start));
  await expect(endDate).toHaveValue(formatDateInput(end));
  await page.screenshot({
    path: info.outputPath("optional-name-term-form.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await page.goto(`/legislative/sessions?term=${id}`);
  await expect(selector).toHaveValue(id!);
  await expect(selector.locator("option:checked")).toHaveText(years);
  await expect(page.locator(".term-selector time")).toHaveText([
    formatDateInput(start),
    formatDateInput(end),
  ]);
  await selector.selectOption(current);
  await expect(selector.locator("option:checked")).toHaveText("2025-Current");
  await expect(
    page.getByRole("heading", { name: "Current Session", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("optional-name-current-selector.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
