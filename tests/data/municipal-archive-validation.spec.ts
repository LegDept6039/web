import { test, expect } from "@playwright/test";
import { parseLegislative } from "../../lib/legislative/validation";

function form(type = "minutes", date = "2026-10-19", operation = "keep") {
  const value = new FormData();
  for (const [key, entry] of Object.entries({
    title: "Published session document",
    document_type: type,
    date,
    description: "Official session document.",
    session_id: "session-221",
    archive_operation: operation,
  }))
    value.set(key, entry);
  return value;
}

test("ordinary edits keep a legacy date-document filename and URL when its date is unchanged", () => {
  for (const [type, path] of [
    ["minutes", "Minutes/2026/64th Regular Session.pdf"],
    ["agenda", "Agenda/2026/64th Regular Session.pdf"],
  ]) {
    const existing = {
      id: "existing",
      published: true,
      document_type: type,
      date: "2026-10-19",
      archive_path: path,
      file_url: "https://legacy.example.test/document.pdf",
    };
    expect(
      parseLegislative("documents", form(type), existing).archive_path,
    ).toBe(path);
    expect(
      parseLegislative("documents", form(type), existing),
    ).not.toHaveProperty("file_url");
    expect(() =>
      parseLegislative("documents", form(type, "2026-10-20"), existing),
    ).toThrow("Select or link");
    expect(() =>
      parseLegislative(
        "documents",
        form(type, "2026-10-20", "upload"),
        existing,
      ),
    ).not.toThrow();
  }
});

test("wrong folder/year and invalid dates never silently preserve an archive binding", () => {
  const existing = {
    id: "existing",
    published: true,
    document_type: "minutes",
    date: "2026-10-19",
    archive_path: "Agenda/2026/AGENDA19102026.pdf",
  };
  expect(() => parseLegislative("documents", form(), existing)).toThrow(
    "Review the saved",
  );
  expect(() =>
    parseLegislative("documents", form(), {
      ...existing,
      archive_path: "Minutes/2025/Old.pdf",
    }),
  ).toThrow("Review the saved");
  expect(() =>
    parseLegislative("documents", form("minutes", "2026-02-30", "upload"), {
      ...existing,
      archive_path: null,
    }),
  ).toThrow("valid date");
});

test("Executive Orders remain outside archive path editing and record type is immutable", () => {
  const existing = {
    id: "existing",
    published: true,
    document_type: "executive-order",
    date: "2026-10-19",
    file_url: "https://legacy.example.test/order.pdf",
  };
  expect(
    parseLegislative("documents", form("executive-order"), existing),
  ).not.toHaveProperty("archive_path");
  expect(() =>
    parseLegislative("documents", form("minutes"), existing),
  ).toThrow("type cannot be changed");
});
