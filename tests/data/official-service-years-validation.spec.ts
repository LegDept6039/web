import { expect, test } from "@playwright/test";
import { parseContent } from "../../lib/admin/content";
import { decodeRecord } from "../../lib/content/schema";
import { readSupabaseCollection } from "../../lib/content/supabase";

function memberForm() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name: "Hon. Mark Joseph P. Gerongco",
    role: "Sangguniang Bayan Member",
    branch: "legislative",
    legislative_role: "SANGGUNIANG_BAYAN",
    description: "",
    published: "on",
    sort_order: "1",
  }))
    form.set(key, value);
  return form;
}

test("member service years are optional and stored separately from the name", () => {
  const form = memberForm();
  expect(parseContent("officials", form)).toMatchObject({
    name: "Hon. Mark Joseph P. Gerongco",
    service_years: "",
    description: "",
  });
  form.set("service_years", "2012");
  expect(parseContent("officials", form)).toMatchObject({
    name: "Hon. Mark Joseph P. Gerongco",
    service_years: "2012",
  });
  form.set("service_years", " 2010 - 2013 ");
  expect(parseContent("officials", form).service_years).toBe("2010–2013");
});

test("an old form preserves service years and a submitted blank clears them", () => {
  const form = memberForm();
  form.set("original", "existing-member");
  form.set("id", "existing-member");
  const existing = { id: "existing-member", service_years: "2012" };
  expect(parseContent("officials", form, existing).service_years).toBe("2012");
  form.set("service_years", "");
  expect(parseContent("officials", form, existing).service_years).toBe("");
});

test("invalid or duplicate years are rejected and year suffixes belong in their own field", () => {
  const form = memberForm();
  for (const years of ["12", "2010/2013", "2010–2013 estimate", "2013–2010"]) {
    form.set("service_years", years);
    expect(() => parseContent("officials", form)).toThrow(/years served/i);
  }
  form.set("service_years", "2012");
  form.append("service_years", "2013");
  expect(() => parseContent("officials", form)).toThrow("Enter one value");
  form.set("service_years", "2012");
  form.set("name", "Hon. Mark Joseph P. Gerongco (2012)");
  expect(() => parseContent("officials", form)).toThrow("Years served");
});

test("the public adapter exposes service years separately and still decodes older rows", async () => {
  const row = {
    id: "member",
    name: "Hon. Mark Joseph P. Gerongco",
    role: "Council member",
    branch: "legislative",
    description: "",
    is_sample: false,
  };
  expect(decodeRecord("officials", row).serviceYears).toBeUndefined();
  const result = await readSupabaseCollection(
    "officials",
    { url: "https://content.example.test", key: "sb_publishable_fixture" },
    async (input) => {
      expect(new URL(input).searchParams.get("select")?.split(",")).toContain(
        "service_years",
      );
      return new Response(JSON.stringify([{ ...row, service_years: "2012" }]), {
        headers: { "content-range": "0-0/1" },
      });
    },
  );
  expect(result[0]).toMatchObject({ name: row.name, serviceYears: "2012" });
});

test("document author and both coauthor labels use names without service metadata", () => {
  for (const collection of ["ordinances", "resolutions"] as const) {
    const document = decodeRecord(collection, {
      id: "document",
      number: "001",
      title: "Linked document",
      date_approved: "2012-01-16",
      year: 2012,
      author: "",
      author_id: "author",
      co_author_id: "coauthor",
      co_author_2_id: "second-coauthor",
      author_record: { name: "Author", service_years: "2010–2013" },
      co_author_record: { name: "First coauthor", service_years: "2012" },
      co_author_2_record: {
        name: "Second coauthor",
        service_years: "2010–2012",
      },
      status: "Approved",
      summary: "Existing document summary",
      is_sample: false,
    });
    expect([document.author, document.coAuthor, document.coAuthor2]).toEqual([
      "Author",
      "First coauthor",
      "Second coauthor",
    ]);
  }
});
