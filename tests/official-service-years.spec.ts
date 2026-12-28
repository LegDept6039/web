import { expect, test, type Locator, type Page } from "@playwright/test";

const office = "10000000-0000-4000-8000-000000000004";
const previousTerm = "20000000-0000-4000-8000-000000000002";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("secretary");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function noPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

function detailValue(details: Locator, label: string) {
  return details
    .locator("div")
    .filter({ has: details.page().getByText(label, { exact: true }) })
    .locator("dd");
}

test("optional years save separately from the member name and can be cleared", async ({
  page,
}, info) => {
  const name = `Service Years Member ${info.project.name}`;
  await login(page);
  await page.goto(`/admin/content/officials/new?office=${office}`);
  const years = page.locator('[name="service_years"]');
  await expect(years).toHaveAccessibleName("Years served (optional)");
  await expect(years).toHaveJSProperty("required", false);
  await expect(years).toHaveAttribute("maxlength", "9");
  await expect(years).toBeEmpty();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page
    .getByRole("combobox", { name: "Official role", exact: true })
    .selectOption("SANGGUNIANG_BAYAN");
  await page.locator('[name="published"]').check();
  await page.locator('[name="sort_order"]').fill("8");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByText("Record saved successfully.", { exact: true }),
  ).toBeVisible();

  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page).toHaveURL(/\/officials\/edit\//);
  await expect(years).toBeEmpty();
  const editUrl = page.url();
  await years.fill("2025-2028");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByText("Record saved successfully.", { exact: true }),
  ).toBeVisible();
  await page.goto(editUrl);
  await expect(
    page.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue(name);
  await expect(years).toHaveValue("2025–2028");
  await noPageOverflow(page);
  await page.screenshot({
    path: info.outputPath("member-years-editor.png"),
    fullPage: true,
  });

  await page.goto("/legislative/members");
  const card = page.locator(".official-card").filter({ hasText: name });
  await expect(card.getByRole("heading")).toHaveText(name);
  await expect(card.locator(".official-service-years")).toHaveText(
    "Years served: 2025–2028",
  );
  await expect(card.locator(".official-description")).toHaveCount(0);

  await page.goto(editUrl);
  await years.fill("");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByText("Record saved successfully.", { exact: true }),
  ).toBeVisible();
  await page.goto(editUrl);
  await expect(years).toBeEmpty();
  await expect(
    page.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue(name);
  await page.goto("/legislative/members");
  await expect(card.getByRole("heading")).toHaveText(name);
  await expect(card.locator(".official-service-years")).toHaveCount(0);
});

test("current cards and previous-term rows show years outside the official name", async ({
  page,
}, info) => {
  await page.goto("/legislative/members");
  const card = page
    .locator(".official-card")
    .filter({ hasText: "Current Member A" });
  await expect(card.getByRole("heading")).toHaveText("Current Member A");
  await expect(card.locator(".official-service-years")).toHaveText(
    "Years served: 2025–2028",
  );
  await noPageOverflow(page);
  await page.screenshot({
    path: info.outputPath("current-member-years.png"),
    fullPage: true,
  });

  await page.goto(`/legislative/members?term=${previousTerm}`);
  const table = page.getByRole("table", { name: "Council directory" });
  await expect(
    table.getByRole("columnheader", { name: "Years served", exact: true }),
  ).toBeVisible();
  const row = table.getByRole("row").filter({ hasText: "Previous Member" });
  await expect(row.getByRole("rowheader").locator("span")).toHaveText(
    "Previous Member",
  );
  await expect(row.locator(".official-service-years")).toHaveText("2022–2023");
  await expect(row.getByRole("rowheader")).not.toContainText("2022–2023");
  await noPageOverflow(page);
  await page.screenshot({
    path: info.outputPath("past-member-years.png"),
    fullPage: true,
  });
});

test("ordinance and resolution authors retain clean names for both co-author slots", async ({
  page,
}) => {
  await login(page);
  for (const [collection, id] of [
    ["ordinances", "service-years-ordinance"],
    ["resolutions", "service-years-resolution"],
  ]) {
    await page.goto(`/admin/content/${collection}/edit/${id}?office=${office}`);
    for (const [label, value, name] of [
      ["Author", "term-current-a", "Current Member A"],
      ["Co-author", "term-current-b", "Current Member B"],
      ["Second co-author", "term-current-c", "Current Member C"],
    ]) {
      const select = page.getByRole("combobox", { name: label, exact: true });
      await expect(select).toHaveValue(value);
      await expect(select.locator(`option[value="${value}"]`)).toHaveText(name);
      await expect(select).not.toContainText(/202[256]–202[378]/);
    }
    await page.goto(`/admin/content/${collection}/view/${id}?office=${office}`);
    const staffDetails = page.locator("main dl");
    await expect(detailValue(staffDetails, "Author")).toHaveText(
      "Current Member A",
    );
    await expect(detailValue(staffDetails, "Co-author")).toHaveText(
      "Current Member B",
    );
    await expect(detailValue(staffDetails, "Second co-author")).toHaveText(
      "Current Member C",
    );
    await page.goto(`/legislative/${collection}/${id}`);
    const details = page.locator('dl[aria-label="Record details"]');
    await expect(details).toBeVisible();
    await expect(detailValue(details, "Author")).toHaveText("Current Member A");
    await expect(detailValue(details, "Co-author")).toHaveText(
      "Current Member B",
    );
    await expect(detailValue(details, "Second co-author")).toHaveText(
      "Current Member C",
    );
    await expect(details).not.toContainText("Years served");
    await noPageOverflow(page);
  }
});
