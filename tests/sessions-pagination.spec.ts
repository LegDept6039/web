import { expect, test } from "@playwright/test";

const sessions = "/legislative/sessions";
const current = "20000000-0000-4000-8000-000000000001";
const previous = "20000000-0000-4000-8000-000000000002";
const emptyTerm = "54000000-0000-4000-8000-000000000001";

test("session pages retain the selected term and show every record once", async ({
  page,
}, info) => {
  await page.goto(sessions);
  const pagination = page.getByRole("navigation", {
    name: "Sessions pagination",
    exact: true,
  });
  const cards = page.locator(".session-card");
  await expect(cards).toHaveCount(12);
  await expect(pagination).toContainText(
    "Showing 1–12 of 31 sessions · Page 1 of 3",
  );
  await expect(
    pagination.getByRole("link", { name: "Previous page", exact: true }),
  ).toHaveCount(0);
  await expect(
    pagination.getByRole("link", { name: "Next page", exact: true }),
  ).toHaveAttribute("href", `?term=${current}&page=2`);
  const names = await cards.getByRole("heading").allTextContents();
  await pagination
    .getByRole("link", { name: "Next page", exact: true })
    .click();
  await expect(pagination).toContainText(
    "Showing 13–24 of 31 sessions · Page 2 of 3",
  );
  await expect(cards).toHaveCount(12);
  names.push(...(await cards.getByRole("heading").allTextContents()));
  const next = pagination.getByRole("link", { name: "Next page", exact: true });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(pagination).toContainText(
    "Showing 25–31 of 31 sessions · Page 3 of 3",
  );
  await expect(cards).toHaveCount(7);
  names.push(...(await cards.getByRole("heading").allTextContents()));
  expect(new Set(names).size).toBe(31);
  await expect(
    pagination.getByRole("link", { name: "Next page", exact: true }),
  ).toHaveCount(0);
  await expect(pagination.locator('[aria-current="page"]')).toHaveText(
    "Page 3",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("sessions-pagination.png"),
    fullPage: true,
  });
  await page
    .getByLabel("Legislative Term", { exact: true })
    .selectOption(previous);
  await expect(page).toHaveURL(`${sessions}?term=${previous}`);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Previous Term Session");
  await expect(pagination).toContainText(
    "Showing 1–1 of 1 sessions · Page 1 of 1",
  );
});

test("invalid page values, oversized pages and empty terms remain usable", async ({
  page,
}) => {
  const pagination = page.getByRole("navigation", {
    name: "Sessions pagination",
    exact: true,
  });
  for (const query of [
    "page=-1",
    "page=0",
    "page=abc",
    "page=1.5",
    "page=2&page=3",
  ]) {
    await page.goto(`${sessions}?term=${current}&${query}`);
    await expect(pagination).toContainText(
      "Showing 1–12 of 31 sessions · Page 1 of 3",
    );
  }
  await page.goto(`${sessions}?term=${current}&page=999999`);
  await expect(pagination).toContainText(
    "Showing 25–31 of 31 sessions · Page 3 of 3",
  );
  await expect(page.locator(".session-card")).toHaveCount(7);
  await page
    .getByLabel("Legislative Term", { exact: true })
    .selectOption(emptyTerm);
  await expect(
    page.getByRole("heading", { name: "No sessions found", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".session-card")).toHaveCount(0);
  await expect(pagination).toContainText(
    "Showing 0–0 of 0 sessions · Page 1 of 1",
  );
  await expect(pagination.getByRole("link")).toHaveCount(0);
  await page
    .getByLabel("Legislative Term", { exact: true })
    .selectOption("unassigned");
  await expect(
    page.getByRole("heading", { name: "No sessions found", exact: true }),
  ).toBeVisible();
});
