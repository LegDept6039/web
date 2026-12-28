import { expect, test, type Page, type TestInfo } from "@playwright/test";

const office = "10000000-0000-4000-8000-000000000004";
const current = "20000000-0000-4000-8000-000000000001";
const previous = "20000000-0000-4000-8000-000000000002";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("vmo");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("combobox", { name: "Legislative Term", exact: true }),
  ).toBeVisible();
}

async function checkTermSwitch(
  page: Page,
  info: TestInfo,
  screenshot: string,
  { apply = false, reducedMotion = false } = {},
) {
  const selector = page.getByRole("combobox", {
    name: "Legislative Term",
    exact: true,
  });
  await expect(selector).toHaveValue(current);
  await selector.selectOption(previous);
  if (apply) {
    await expect(
      page.getByRole("status", { name: "Loading term records" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
  }
  const pending = page.locator('.term-navigation[data-pending="true"]');
  const loading = page.getByRole("status", {
    name: "Loading term records",
    exact: true,
  });
  await expect(pending).toBeVisible();
  await expect(loading).toBeVisible();
  await expect(page.locator(".term-results")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.locator(".term-results table")).toHaveCount(0);
  const skeleton = page.locator(".term-results .skeleton").first();
  await expect(skeleton).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("cursor", "progress");
  await expect(page.locator("body")).toHaveCSS("cursor", "progress");
  await expect(selector).toHaveCSS("cursor", "progress");
  if (reducedMotion) await expect(skeleton).toHaveCSS("animation-name", "none");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath(`${screenshot}.png`),
    fullPage: true,
  });
  await expect(page).toHaveURL(new RegExp(`[?&]term=${previous}(?:&|$)`));
  await expect(loading).toHaveCount(0);
  await expect(pending).toHaveCount(0);
  await expect(selector).toHaveValue(previous);
  await expect(page.locator("html")).not.toHaveCSS("cursor", "progress");
  await expect(selector).not.toHaveCSS("cursor", "progress");
  await expect(page.locator(".term-results")).toBeVisible();
  await expect(page.locator(".term-results")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  expect(new URL(page.url()).searchParams.has("historicalPage")).toBe(false);
}

test("public term switches replace results with a skeleton and clear the progress cursor", async ({
  page,
}, info) => {
  for (const section of [
    "members",
    "committees",
    "sessions",
    "ordinances",
    "resolutions",
    "documents",
  ]) {
    await test.step(section, async () => {
      await page.goto(
        `/legislative/${section}?term=${current}&page=2&historicalPage=3`,
      );
      await checkTermSwitch(page, info, `public-${section}-loading`);
      if (section === "members")
        await expect(
          page.getByRole("table", { name: "Council directory" }),
        ).toContainText("Previous Member");
      if (section === "sessions")
        await expect(
          page.getByRole("heading", { name: "Previous Session", exact: true }),
        ).toBeVisible();
    });
  }
  await test.step("leaving a pending switch clears loading feedback", async () => {
    await page.goto(`/legislative/members?term=${current}`);
    await page
      .getByRole("combobox", { name: "Legislative Term", exact: true })
      .selectOption(previous);
    await expect(
      page.getByRole("status", { name: "Loading term records", exact: true }),
    ).toBeVisible();
    await page.locator("header a.brand").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(".term-navigation")).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveCSS("cursor", "progress");
  });
});

test("admin dashboard and record lists show term loading feedback without losing office filters", async ({
  page,
}, info) => {
  await signIn(page);
  for (const section of [
    "dashboard",
    "officials",
    "committees",
    "sessions",
    "documents",
  ]) {
    await test.step(section, async () => {
      const path =
        section === "dashboard" ? "/admin" : `/admin/content/${section}`;
      await page.goto(
        `${path}?office=${office}&term=${current}&page=2&historicalPage=3`,
      );
      await checkTermSwitch(page, info, `admin-${section}-loading`, {
        apply: section === "documents",
      });
      expect(new URL(page.url()).searchParams.get("office")).toBe(office);
      if (section === "dashboard")
        await expect(
          page.locator(".legislative-summary-grid .legislative-count").first(),
        ).toHaveText("1");
      if (section === "officials")
        await expect(page.locator(".admin-table")).toContainText(
          "Previous Member",
        );
      if (section === "sessions")
        await expect(page.locator(".admin-table")).toContainText(
          "Previous Session",
        );
    });
  }
});

test("term skeletons respect reduced motion and document filters survive submission", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/legislative/members?term=${current}`);
  await checkTermSwitch(page, info, "reduced-motion-public-loading", {
    reducedMotion: true,
  });
  await signIn(page);
  await page.goto(
    `/admin/content/documents?office=${office}&term=${current}&type=agenda&q=Retained&sort=title`,
  );
  await checkTermSwitch(page, info, "reduced-motion-admin-loading", {
    apply: true,
    reducedMotion: true,
  });
  const params = new URL(page.url()).searchParams;
  expect(params.get("office")).toBe(office);
  expect(params.get("type")).toBe("agenda");
  expect(params.get("q")).toBe("Retained");
  expect(params.get("sort")).toBe("title");
  await page.goBack();
  await expect(
    page.getByRole("combobox", { name: "Legislative Term", exact: true }),
  ).toHaveValue(current);
  await expect(
    page.getByRole("textbox", { name: "Search title", exact: true }),
  ).toHaveValue("Retained");
  await expect(
    page.getByRole("combobox", { name: "Sort by", exact: true }),
  ).toHaveValue("title");
  await page.goForward();
  await expect(
    page.getByRole("combobox", { name: "Legislative Term", exact: true }),
  ).toHaveValue(previous);
  await expect(page.locator("html")).not.toHaveCSS("cursor", "progress");
});
