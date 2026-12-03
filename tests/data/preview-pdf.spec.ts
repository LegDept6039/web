import { test, expect } from "@playwright/test";
import { resolutionPreviewPdfUrl } from "../../lib/legislative/preview-pdf";
import type { LegislativeDocument } from "../../types";

const target: LegislativeDocument = {
  id: "preview-target",
  number: "221-2026",
  dateApproved: "2026-10-19",
  year: 2026,
  contentScope: "legislative",
  title: "Published resolution",
  author: "Council author",
  status: "Approved",
  summary: "Verified resolution text.",
  pdfUrl: "https://records.example.test/original.pdf",
};
const url = "https://test-archive.example.test/RN2212026.pdf";
const preview = { VERCEL_ENV: "preview", ARCHIVE_TEST_PDF_URL: url };

test("the exact Preview resolution uses the full configured HTTPS PDF URL", () => {
  expect(resolutionPreviewPdfUrl(target, preview)).toBe(url);
  expect(
    resolutionPreviewPdfUrl({ ...target, number: " 221-2026 " }, preview),
  ).toBe(url);
  const full = `${url}?version=published&download=0`;
  expect(
    resolutionPreviewPdfUrl(target, { ...preview, ARCHIVE_TEST_PDF_URL: full }),
  ).toBe(full);
  expect(target.pdfUrl).toBe("https://records.example.test/original.pdf");
});

test("production, development and unspecified environments never use the test URL", () => {
  for (const VERCEL_ENV of [
    undefined,
    "",
    "production",
    "development",
    "Preview",
  ])
    expect(
      resolutionPreviewPdfUrl(target, { ...preview, VERCEL_ENV }),
    ).toBeUndefined();
});

test("other numbers, dates and content scopes keep their ordinary attachments", () => {
  const unrelated: Partial<LegislativeDocument>[] = [
    { number: "232-2026" },
    { number: "221-2025" },
    { number: "Resolution No. 221-2026" },
    { dateApproved: "2026-10-20" },
    { dateApproved: "2025-10-19" },
    { contentScope: "executive" },
    { contentScope: undefined },
  ];
  for (const change of unrelated)
    expect(
      resolutionPreviewPdfUrl({ ...target, ...change }, preview),
    ).toBeUndefined();
});

test("missing, malformed, non-HTTPS and credential-bearing URLs fall back", () => {
  for (const ARCHIVE_TEST_PDF_URL of [
    undefined,
    "",
    "   ",
    "not a URL",
    "/RN2212026.pdf",
    "//test-archive.example.test/RN2212026.pdf",
    "http://test-archive.example.test/RN2212026.pdf",
    "javascript:alert(1)",
    "data:application/pdf;base64,JVBERg==",
    "ftp://test-archive.example.test/RN2212026.pdf",
    "https://test-archive.example.test/with space.pdf",
    "https://test-archive.example.test/with\nnewline.pdf",
    "https://test-archive.example.test/with\\backslash.pdf",
    "https://user:password@test-archive.example.test/RN2212026.pdf",
    "https://user@test-archive.example.test/RN2212026.pdf",
  ])
    expect(
      resolutionPreviewPdfUrl(target, { ...preview, ARCHIVE_TEST_PDF_URL }),
    ).toBeUndefined();
});
