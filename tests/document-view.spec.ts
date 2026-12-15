import { test, expect } from "@playwright/test";

for (const record of [
  {
    kind: "ordinances",
    id: "water-safety",
    heading: "Ordinance No. 01-2026",
    body: "A sample ordinance outlining water quality monitoring",
  },
  {
    kind: "resolutions",
    id: "health-outreach",
    heading: "Resolution No. 42-2026",
    body: "A sample resolution supporting coordination",
  },
]) {
  test(`${record.kind} record is readable and its published PDF opens`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto(`/legislative/${record.kind}?term=unassigned`);
    const row = page
      .locator(".legislative-table tbody tr")
      .filter({ has: page.locator(`a[href*="/${record.id}"]`) });
    await expect(row).toHaveCount(1);
    await expect(row.locator('td[data-label="No."]')).toHaveText(
      record.heading.split(" No. ")[1],
    );
    await row.getByRole("link", { name: "View record" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      record.heading,
    );
    await expect(page.locator(".record-body")).toContainText(record.body);
    await expect(
      page.getByText("Date approved", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".record-pdf-preview")).toHaveCount(0);

    const response = await page.reload();
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      record.heading,
    );
    await expect(page.locator(".record-body")).toContainText(record.body);

    const attachment = page.getByRole("link", {
      name:
        record.kind === "resolutions"
          ? "Open PDF in new tab"
          : "View PDF document",
      exact: true,
    });
    if (record.kind === "resolutions") {
      await expect(page.locator(".record-attachment")).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Document Attachment", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText("PDF not found", { exact: true }),
      ).toHaveCount(0);
    }
    await expect(attachment).toHaveAttribute(
      "href",
      "/documents/sample-legislative-document.pdf",
    );
    const [pdfTab] = await Promise.all([
      page.waitForEvent("popup"),
      attachment.click(),
    ]);
    await expect(pdfTab).toHaveURL(
      /\/documents\/sample-legislative-document\.pdf$/,
    );
    const pdf = await page.request.get(pdfTab.url());
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    await pdfTab.close();

    await expect(
      page.getByRole("link", { name: `Back to ${record.kind}` }),
    ).toBeVisible();
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`${record.kind}-record.png`),
      fullPage: true,
    });
  });
}
