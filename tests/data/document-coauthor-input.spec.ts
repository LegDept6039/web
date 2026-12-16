import { test, expect } from "@playwright/test";
import { parseLegislative } from "../../lib/legislative/validation";

function form() {
  const value = new FormData();
  for (const [key, entry] of Object.entries({
    title: "Council measure",
    number: "063",
    date_approved: "2026-04-13",
    year: "2026",
    author_id: "author",
    co_author_id: "coauthor-one",
    co_author_2_id: "coauthor-two",
    committee_id: "committee",
    session_id: "session",
    summary: "Full supplied title and text.",
  }))
    value.set(key, entry);
  return value;
}

for (const collection of ["ordinances", "resolutions"] as const) {
  test(`${collection}: two coauthors save, survive older clients, and clear explicitly`, () => {
    const input = form();
    const created = parseLegislative(collection, input, null);
    expect(created).toMatchObject({
      author_id: "author",
      co_author_id: "coauthor-one",
      co_author_2_id: "coauthor-two",
    });
    input.delete("co_author_2_id");
    const existing = {
      ...created,
      id: "saved",
      published: true,
      sort_order: 7,
    };
    const olderEdit = parseLegislative(collection, input, existing);
    expect(olderEdit).toMatchObject({
      id: "saved",
      sort_order: 7,
      co_author_2_id: "coauthor-two",
    });
    input.set("co_author_2_id", "");
    expect(
      parseLegislative(collection, input, existing).co_author_2_id,
    ).toBeNull();
    input.delete("co_author_2_id");
    expect(
      parseLegislative(collection, input, { ...existing, co_author_2_id: null })
        .co_author_2_id,
    ).toBeNull();
  });

  test(`${collection}: duplicate people, missing first slot and repeated form fields are rejected`, () => {
    for (const person of ["author", "coauthor-one"]) {
      const input = form();
      input.set("co_author_2_id", person);
      expect(() => parseLegislative(collection, input, null)).toThrow(
        "different officials",
      );
    }
    const missingFirst = form();
    missingFirst.set("co_author_id", "");
    expect(() => parseLegislative(collection, missingFirst, null)).toThrow(
      "first co-author",
    );
    for (const key of ["author_id", "co_author_id", "co_author_2_id"]) {
      const input = form();
      input.append(key, "third-person");
      expect(() => parseLegislative(collection, input, null)).toThrow(
        "exactly one author",
      );
    }
  });

  test(`${collection}: mass motion clears saved second coauthor and rejects submitted individual credits`, () => {
    const input = form();
    const existing = {
      ...parseLegislative(collection, input, null),
      published: true,
    };
    input.set("approval_mode", "mass_motion");
    expect(() => parseLegislative(collection, input, existing)).toThrow(
      "cannot have an individual author",
    );
    input.delete("author_id");
    input.delete("co_author_id");
    expect(() => parseLegislative(collection, input, existing)).toThrow(
      "cannot have an individual author",
    );
    input.delete("co_author_2_id");
    expect(parseLegislative(collection, input, existing)).toMatchObject({
      approval_mode: "mass_motion",
      author_id: null,
      co_author_id: null,
      co_author_2_id: null,
      author: "",
      co_author: null,
    });
  });
}
