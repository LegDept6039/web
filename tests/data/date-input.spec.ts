import { test, expect } from "@playwright/test";
import {
  dateInputError,
  formatDateInput,
  parseDateInput,
} from "../../lib/admin/date-input";

test("named dates round-trip to ISO without locale or timezone ambiguity", () => {
  for (const [text, iso, display] of [
    ["December 28, 2026", "2026-12-28", "December 28, 2026"],
    ["  january 02, 2026  ", "2026-01-02", "January 2, 2026"],
    ["Aug 8 2025", "2025-08-08", "August 8, 2025"],
    ["February 29, 2024", "2024-02-29", "February 29, 2024"],
    ["February 29, 2000", "2000-02-29", "February 29, 2000"],
    ["December 31, 1999", "1999-12-31", "December 31, 1999"],
    ["January 1, 0001", "0001-01-01", "January 1, 0001"],
    ["December 31, 9999", "9999-12-31", "December 31, 9999"],
    ["2026-12-28", "2026-12-28", "December 28, 2026"],
  ]) {
    expect(parseDateInput(text)).toBe(iso);
    expect(formatDateInput(iso)).toBe(display);
    expect(parseDateInput(display)).toBe(iso);
  }
});

test("ambiguous, incomplete and impossible dates cannot become saved values", () => {
  for (const text of [
    "",
    "12/11/2026",
    "11/12/2026",
    "28/12/2026",
    "December",
    "December 28",
    "Decem 28, 2026",
    "January 1, 26",
    "January 1, 0000",
    "February 29, 2025",
    "February 29, 1900",
    "April 31, 2026",
    "January 0, 2026",
    "January 32, 2026",
    "2026-02-30",
    "2026-13-01",
  ])
    expect(parseDateInput(text)).toBe("");
  expect(dateInputError("")).toBe("");
  expect(dateInputError("   ")).toContain("Enter a real date");
  expect(dateInputError("February 29, 2025")).toContain("Enter a real date");
  expect(formatDateInput("2026-02-30")).toBe("");
});

test("range validation keeps inclusive ISO bounds and readable messages", () => {
  const min = "2025-07-01",
    max = "2028-06-30";
  for (const text of ["July 1, 2025", "June 30, 2028", "December 28, 2026"])
    expect(dateInputError(text, min, max)).toBe("");
  expect(dateInputError("June 30, 2025", min, max)).toBe(
    "Enter July 1, 2025 or later.",
  );
  expect(dateInputError("July 1, 2028", min, max)).toBe(
    "Enter June 30, 2028 or earlier.",
  );
});
