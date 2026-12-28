import { test, expect } from "@playwright/test";
const office = "10000000-0000-4000-8000-000000000004";

test("historical documents save without a session and keep optional links on edit", async ({
  page,
}, info) => {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("vmo");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.locator("main .legislative-summary-grid").first(),
  ).toBeVisible();
  for (const type of ["ordinances", "resolutions", "agenda", "minutes"]) {
    const collection = ["agenda", "minutes"].includes(type)
      ? "documents"
      : type;
    await page.goto(
      `/admin/content/${collection}/new?office=${office}${collection === "documents" ? `&type=${type}` : ""}`,
    );
    await page.getByLabel("Date", { exact: true }).fill("November 15, 2024");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "No session is saved for this date." }),
    ).toBeVisible();
    await page
      .getByLabel("Title", { exact: true })
      .fill(`Historical ${type} ${info.project.name}`);
    if (collection !== "documents") {
      await page
        .getByLabel("Document Number", { exact: true })
        .fill(`HIST-${info.project.name}`);
      await page
        .getByLabel("Approval method", { exact: true })
        .selectOption("mass_motion");
      await page.getByLabel("Year", { exact: true }).fill("2024");
      await page
        .getByLabel("Category", { exact: true })
        .selectOption("term-previous-committee");
    }
    await page
      .getByLabel("Body", { exact: true })
      .fill("Preserved historical document body.");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    const id = new URL(page.url()).searchParams.get("saved");
    expect(id).toBeTruthy();
    await page.goto(`/admin/content/${collection}/edit/${id}?office=${office}`);
    await expect(
      page.getByRole("combobox", { name: "Session", exact: true }),
    ).toHaveValue("");
    await page.getByLabel("Date", { exact: true }).fill("November 16, 2024");
    const session = page.getByRole("combobox", {
      name: "Session",
      exact: true,
    });
    await expect(session).not.toHaveAttribute("required");
    await expect(session).toHaveValue("");
    await session.selectOption("term-old-session");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    await page.goto(`/admin/content/${collection}/edit/${id}?office=${office}`);
    await expect(
      page.getByRole("combobox", { name: "Session", exact: true }),
    ).toHaveValue("term-old-session");
    await page
      .getByLabel("Body", { exact: true })
      .fill("Edited historical body; keep its session link.");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    await page.goto(`/admin/content/${collection}/edit/${id}?office=${office}`);
    await expect(
      page.getByRole("combobox", { name: "Session", exact: true }),
    ).toHaveValue("term-old-session");
  }
  await page.screenshot({
    path: info.outputPath("historical-session-optional.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
