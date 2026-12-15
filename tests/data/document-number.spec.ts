import { test, expect } from "@playwright/test";
import {
  documentNumberForEditor,
  documentNumberForDisplay,
  documentNumberForSave,
} from "../../lib/legislative/document-number";
import { expectedArchiveDocumentPath } from "../../lib/legislative/archive-path";

test("public document numbers combine number and year without changing stored values", () => {
  for (const [number, year, display] of [
    ["221", 2026, "221-2026"],
    ["003", 2026, "003-2026"],
    ["078-A", 2025, "078-A-2025"],
    ["AO03", 2026, "AO03-2026"],
    ["221-2026", 2026, "221-2026"],
    [" 003-2026 ", 2026, "003-2026"],
    [" 221 ", 2026, "221-2026"],
  ] as const) {
    const record = { number, year };
    expect(documentNumberForDisplay(record.number, record.year)).toBe(display);
    expect(record).toEqual({ number, year });
  }
});

test("separate number/year fields preserve zeros and the same archive destination", () => {
  for (const number of [
    "221-2026",
    "003-2026",
    "078-A-2026",
    "AO03",
    "221-2025-2026",
    "221-2026-2026",
  ]) {
    const separate = documentNumberForEditor(number, 2026);
    expect(expectedArchiveDocumentPath("resolutions", 2026, separate)).toBe(
      expectedArchiveDocumentPath("resolutions", 2026, number),
    );
  }
  expect(documentNumberForEditor("221-2026", 2026)).toBe("221");
  expect(documentNumberForEditor("003-2026", 2026)).toBe("003");
  expect(documentNumberForEditor("221-2025", 2026)).toBe("221-2025");
  expect(documentNumberForEditor("221-2026", "")).toBe("221-2026");
});

test("saving an unchanged displayed number preserves its stored reference", () => {
  const original = { number: "003-2026", year: 2026 };
  expect(documentNumberForSave("003", "2026", original)).toBe("003-2026");
  expect(documentNumberForSave("004", "2026", original)).toBe("004");
  expect(documentNumberForSave("003", "2027", original)).toBe("003");
  expect(documentNumberForSave("003", "2026", {})).toBe("003");
});
