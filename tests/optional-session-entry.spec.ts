import { test, expect, type Page } from "@playwright/test";

const office = "10000000-0000-4000-8000-000000000004";
const types = ["ordinance", "resolution", "agenda", "minutes"] as const;
type DocumentType = (typeof types)[number];

function collection(type: DocumentType) {
  return type === "ordinance"
    ? "ordinances"
    : type === "resolution"
      ? "resolutions"
      : "documents";
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill("vmo");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.locator("main .legislative-summary-grid").first(),
  ).toBeVisible();
}

async function fillDocument(
  page: Page,
  type: DocumentType,
  title: string,
  date: string,
  number: string,
) {
  const target = collection(type);
  await page.goto(
    `/admin/content/${target}/new?office=${office}${target === "documents" ? `&type=${type}` : ""}`,
  );
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Title", { exact: true }).fill(title);
  if (target !== "documents") {
    await page.getByLabel("Document Number", { exact: true }).fill(number);
    await page.getByLabel("Year", { exact: true }).fill("2025");
    await page
      .getByLabel("Approval method", { exact: true })
      .selectOption("mass_motion");
    await page
      .getByLabel("Category", { exact: true })
      .selectOption("term-committee");
  }
  await page
    .getByLabel("Body", { exact: true })
    .fill("Document saved without a required session relationship.");
}

for (const type of types) {
  test(`${type} saves unlinked with no, one or multiple current sessions and rejects a forged link`, async ({
    page,
  }, info) => {
    await signIn(page);
    const cases = [
      {
        date: "August 10, 2025",
        notice: "No session is saved for this date.",
        options: [""],
      },
      {
        date: "August 8, 2025",
        notice: "6th Regular Session is already saved for this date.",
        options: ["", "sixth-session"],
      },
      {
        date: "August 9, 2025",
        notice: "2 sessions are already saved for this date.",
        options: ["", "seventh-session", "special-session"],
      },
    ];
    let lastEditUrl = "";
    for (const [index, scenario] of cases.entries()) {
      await fillDocument(
        page,
        type,
        `Optional ${type} ${index} ${info.project.name}`,
        scenario.date,
        `OPT-${index}-${info.project.name}`,
      );
      const session = page.getByRole("combobox", {
        name: "Session",
        exact: true,
      });
      await expect(session).not.toHaveAttribute("required");
      await expect(session).toHaveValue("");
      await expect(
        page.getByRole("status").filter({ hasText: scenario.notice }),
      ).toBeVisible();
      expect(
        await session
          .locator("option")
          .evaluateAll((options: HTMLOptionElement[]) =>
            options.map((option) => option.value),
          ),
      ).toEqual(scenario.options);
      await page
        .getByRole("button", { name: "Save record", exact: true })
        .click();
      await expect(page.locator(".admin-table")).toBeVisible();
      const id = new URL(page.url()).searchParams.get("saved");
      expect(id).toBeTruthy();
      lastEditUrl = `/admin/content/${collection(type)}/edit/${id}?office=${office}`;
      await page.goto(lastEditUrl);
      await expect(session).toHaveValue("");
      await expect(
        page.getByRole("status", {
          name: "Assigned Legislative Term",
          exact: true,
        }),
      ).toHaveText("Current Council 2025-Current");
    }

    // Send a session ID that the date-filtered UI never offers. The server must
    // validate the relationship even though the link itself is optional.
    await page
      .getByRole("combobox", { name: "Session", exact: true })
      .evaluate((element: HTMLSelectElement) => {
        element.add(
          new Option("Forged session on another date", "term-old-session"),
        );
        element.value = "term-old-session";
        element.form!.requestSubmit();
      });
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Session must match the document date, Legislative office and term",
    );
    await page.goto(lastEditUrl);
    const session = page.getByRole("combobox", {
      name: "Session",
      exact: true,
    });
    await expect(session).toHaveValue("");
    await session.selectOption("special-session");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    await page.goto(lastEditUrl);
    await expect(session).toHaveValue("special-session");
    await page
      .getByLabel("Body", { exact: true })
      .fill("An unrelated edit preserves the explicitly chosen session.");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    await page.goto(lastEditUrl);
    await expect(session).toHaveValue("special-session");
    await session.selectOption("");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await expect(page.locator(".admin-table")).toBeVisible();
    await page.goto(lastEditUrl);
    await expect(session).toHaveValue("");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`${type}-optional-session.png`),
      fullPage: true,
    });
  });
}
