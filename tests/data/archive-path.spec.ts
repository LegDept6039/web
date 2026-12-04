import { test, expect } from "@playwright/test";
import {
  archiveDocumentPath,
  parseArchivePath,
  archiveFilename,
  archivePdfUrl,
  archiveCollectionForRecord,
  archiveRecordIdentity,
  archiveDateYear,
  expectedArchiveDocumentPath,
} from "../../lib/legislative/archive-path";
import { readPublishedArchiveAttachment } from "../../lib/legislative/archive-publication";
import type { ContentFetch } from "../../lib/content/supabase";

const preview = {
  VERCEL_ENV: "preview",
  ARCHIVE_BASE_URL: "https://archive.example.test/published",
};

test("staff filenames derive type and year without storing a tunnel address", () => {
  expect(archiveDocumentPath("resolutions", 2026, "RN2212026.pdf")).toBe(
    "Resolution/2026/RN2212026.pdf",
  );
  expect(
    archiveDocumentPath("ordinances", 2025, "Council form (final)_1.PDF"),
  ).toBe("Ordinance/2025/Council form (final)_1.PDF");
  expect(archiveFilename("Resolution/2026/RN2212026.pdf")).toBe(
    "RN2212026.pdf",
  );
  expect(archiveFilename(null)).toBe("");
  expect(archiveFilename("https://old.example.test/record.pdf")).toBe("");
});

test("canonical paths parse into a precise document type, year and basename", () => {
  expect(parseArchivePath("Resolution/2026/RN2212026.pdf")).toEqual({
    collection: "resolutions",
    year: 2026,
    filename: "RN2212026.pdf",
    path: "Resolution/2026/RN2212026.pdf",
  });
  expect(parseArchivePath("Ordinance/2025/Annual budget.PDF")).toMatchObject({
    collection: "ordinances",
    year: 2025,
    filename: "Annual budget.PDF",
  });
  for (const [collection, folder, filename] of [
    ["minutes", "Minutes", "MINUTE19102026.pdf"],
    ["agenda", "Agenda", "AGENDA19102026.pdf"],
  ] as const) {
    expect(archiveDocumentPath(collection, 2026, filename)).toBe(
      `${folder}/2026/${filename}`,
    );
    expect(parseArchivePath(`${folder}/2026/${filename}`)).toEqual({
      collection,
      year: 2026,
      filename,
      path: `${folder}/2026/${filename}`,
    });
    expect(
      archivePdfUrl(`${folder}/2026/${filename}`, collection, 2026, preview),
    ).toBe(`https://archive.example.test/published/${folder}/2026/${filename}`);
  }
});

test("all four archive destinations use existing record identity fields", () => {
  expect(archiveCollectionForRecord("resolutions")).toBe("resolutions");
  expect(archiveCollectionForRecord("ordinances")).toBe("ordinances");
  expect(archiveCollectionForRecord("documents", "minutes")).toBe("minutes");
  expect(archiveCollectionForRecord("documents", "agenda")).toBe("agenda");
  for (const type of [
    "executive-order",
    "transparency-report",
    "resolution",
    null,
  ])
    expect(archiveCollectionForRecord("documents", type)).toBeUndefined();
  expect(archiveCollectionForRecord("news", "minutes")).toBeUndefined();
  for (const [collection, row, expected] of [
    [
      "resolutions",
      { year: 2026, number: "00221-2026" },
      "Resolution/2026/RN002212026.pdf",
    ],
    [
      "ordinances",
      { year: 2026, number: "003-2026" },
      "Ordinance/2026/ON0032026.pdf",
    ],
    [
      "minutes",
      { date: "2026-10-19", year: 1900, number: "forged" },
      "Minutes/2026/MINUTE19102026.pdf",
    ],
    ["agenda", { date: "2026-01-09" }, "Agenda/2026/AGENDA09012026.pdf"],
  ] as const) {
    const identity = archiveRecordIdentity(collection, row);
    expect(
      expectedArchiveDocumentPath(
        collection,
        identity.year,
        identity.reference,
      ),
    ).toBe(expected);
  }
});

test("date-based names validate the real calendar date and its folder year", () => {
  expect(expectedArchiveDocumentPath("minutes", 2024, "2024-02-29")).toBe(
    "Minutes/2024/MINUTE29022024.pdf",
  );
  for (const date of [
    "2026-02-29",
    "2026-04-31",
    "2026-00-19",
    "2026-10-00",
    "2026-10-32",
    "2026-1-09",
    "2026-01-9",
    "2026-10-19T00:00:00Z",
    "2026-10-19\n",
    "../../secret",
    "",
  ]) {
    expect(archiveDateYear(date), date).toBeUndefined();
    for (const collection of ["minutes", "agenda"] as const)
      expect(
        () => expectedArchiveDocumentPath(collection, 2026, date),
        date,
      ).toThrow();
  }
  expect(archiveDateYear(null)).toBeUndefined();
  expect(archiveDateYear("2026-10-19")).toBe(2026);
  expect(() =>
    expectedArchiveDocumentPath("agenda", 2025, "2026-10-19"),
  ).toThrow();
});

test("unsafe or ambiguous filenames never become archive paths", () => {
  for (const filename of [
    "",
    "../private.pdf",
    "a..pdf",
    "/RN2212026.pdf",
    "folder/a.pdf",
    "folder\\a.pdf",
    "https://archive.example.test/a.pdf",
    "a%2fb.pdf",
    "a:password.pdf",
    "a?x.pdf",
    "a#x.pdf",
    "a\n.pdf",
    "a\u0000.pdf",
    "a.pdf\n",
    "a.pdf\r",
    "a.pdf\u0000",
    "\na.pdf",
    "\ra.pdf",
    "a.txt",
    "a.pdf.exe",
    ".hidden.pdf",
    "-hidden.pdf",
    "é.pdf",
    `${"a".repeat(177)}.pdf`,
  ])
    expect(
      () => archiveDocumentPath("resolutions", 2026, filename),
      filename,
    ).toThrow();
  expect(
    archiveDocumentPath("resolutions", 2026, `${"a".repeat(176)}.pdf`),
  ).toHaveLength("Resolution/2026/".length + 180);
  for (const year of [NaN, Infinity, 2026.5, 0, -2026])
    expect(() =>
      archiveDocumentPath("resolutions", year, "RN2212026.pdf"),
    ).toThrow();
});

test("noncanonical paths, traversal and wrong segments fail parsing", () => {
  for (const path of [
    null,
    undefined,
    221,
    {},
    "",
    "resolution/2026/a.pdf",
    "Resolutions/2026/a.pdf",
    "/Resolution/2026/a.pdf",
    "Resolution/2026/a.pdf/extra",
    "Resolution/26/a.pdf",
    "Resolution/02026/a.pdf",
    "Resolution/2026\n/a.pdf",
    "Resolution/2026/../a.pdf",
    "Resolution/2026/a%2fb.pdf",
    "Resolution\\2026\\a.pdf",
    " Resolution/2026/a.pdf",
    "Resolution/2026/a.pdf ",
    "Resolution/2026/a.pdf\n",
    "Resolution/2026/a.pdf\r",
    "Resolution/2026/a.pdf\u0000",
    "\nResolution/2026/a.pdf",
    "\rResolution/2026/a.pdf",
  ])
    expect(parseArchivePath(path), String(path)).toBeUndefined();
});

test("changing only the base moves public links while keeping the canonical path", () => {
  const path = "Resolution/2026/Council copy (1).pdf";
  const first = archivePdfUrl(path, "resolutions", 2026, preview);
  const next = archivePdfUrl(path, "resolutions", 2026, {
    ...preview,
    ARCHIVE_BASE_URL: "https://changed.example.test/second-root/",
  });
  expect(first).toBe(
    "https://archive.example.test/published/Resolution/2026/Council%20copy%20(1).pdf",
  );
  expect(next).toBe(
    "https://changed.example.test/second-root/Resolution/2026/Council%20copy%20(1).pdf",
  );
  expect(parseArchivePath(path)?.path).toBe(path);
});

test("configured Production and Preview links fail closed across type/year or with unsafe bases", () => {
  const path = "Resolution/2026/RN2212026.pdf";
  expect(
    archivePdfUrl(path, "resolutions", 2026, {
      ...preview,
      VERCEL_ENV: "production",
    }),
  ).toBe(
    "https://archive.example.test/published/Resolution/2026/RN2212026.pdf",
  );
  for (const VERCEL_ENV of [undefined, "", "development", "Preview"])
    expect(
      archivePdfUrl(path, "resolutions", 2026, { ...preview, VERCEL_ENV }),
    ).toBeUndefined();
  expect(archivePdfUrl(path, "ordinances", 2026, preview)).toBeUndefined();
  expect(archivePdfUrl(path, "resolutions", 2025, preview)).toBeUndefined();
  for (const ARCHIVE_BASE_URL of [
    undefined,
    "",
    "http://archive.example.test",
    "//archive.example.test",
    "javascript:alert(1)",
    "https://user:password@archive.example.test",
    "https://archive.example.test/base?token=1",
    "https://archive.example.test/base#fragment",
    "https://archive.example.test/a%2fb",
  ])
    expect(
      archivePdfUrl(path, "resolutions", 2026, {
        ...preview,
        ARCHIVE_BASE_URL,
      }),
      String(ARCHIVE_BASE_URL),
    ).toBeUndefined();
});

test("public publication lookup uses anonymous, current, narrowly filtered rows", async () => {
  const path = "Resolution/2026/RN2212026.pdf";
  const config = {
    url: "https://fixture.supabase.test",
    key: "sb_publishable_test",
  };
  const row = {
    id: "resolution",
    archive_path: path,
    year: 2026,
    published: true,
    content_scope: "legislative",
  };
  const calls: { url: URL; init: RequestInit }[] = [];
  let rows: unknown[] = [row];
  const fetcher: ContentFetch = async (url, init) => {
    calls.push({ url: new URL(url), init });
    return Response.json(rows);
  };
  expect(await readPublishedArchiveAttachment(path, config, fetcher)).toBe(
    true,
  );
  rows = [];
  expect(await readPublishedArchiveAttachment(path, config, fetcher)).toBe(
    false,
  );
  for (const change of [
    { published: false },
    { content_scope: "executive" },
    { year: 2025 },
    { archive_path: "Resolution/2026/Other.pdf" },
  ]) {
    rows = [{ ...row, ...change }];
    expect(await readPublishedArchiveAttachment(path, config, fetcher)).toBe(
      false,
    );
  }
  expect(calls).toHaveLength(6);
  for (const { url, init } of calls) {
    expect(url.pathname).toBe("/rest/v1/resolutions");
    expect(url.searchParams.get("archive_path")).toBe(`eq.${path}`);
    expect(url.searchParams.get("published")).toBe("eq.true");
    expect(url.searchParams.get("content_scope")).toBe("eq.legislative");
    expect(url.searchParams.get("year")).toBe("eq.2026");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(url.searchParams.get("select")).not.toMatch(
      /summary|pdf_url|author/,
    );
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe("error");
    const headers = new Headers(init.headers);
    expect(headers.get("apikey")).toBe(config.key);
    expect(headers.has("authorization")).toBe(false);
    expect(headers.has("cookie")).toBe(false);
  }
});

test("publication equality finds literal stored paths, including spaces and parentheses, without removing quotes", async () => {
  const config = {
    url: "https://fixture.supabase.test",
    key: "sb_publishable_test",
  };
  const examples = [
    ["resolutions", "Resolution/2026/RN2212026.pdf"],
    ["resolutions", "Resolution/2026/Council copy (1).pdf"],
    ["ordinances", "Ordinance/2025/Annual budget (final)_001.PDF"],
  ] as const;
  const records = examples.map(([collection, path], index) => ({
    collection,
    id: `published-${index}`,
    archive_path: path,
    year: Number(path.split("/")[1]),
    published: true,
    content_scope: "legislative",
  }));
  const calls: URL[] = [];
  const fetcher: ContentFetch = async (input) => {
    const url = new URL(input);
    calls.push(url);
    const collection = url.pathname.split("/").at(-1);
    // Equality values are literal after "eq.". In particular, surrounding
    // JSON quotes must never be silently stripped by this test transport.
    const matching = records.filter(
      (row) =>
        row.collection === collection &&
        (["archive_path", "year", "published", "content_scope"] as const).every(
          (column) => url.searchParams.get(column) === `eq.${row[column]}`,
        ),
    );
    return Response.json(
      matching.slice(0, Number(url.searchParams.get("limit"))),
    );
  };
  for (const [collection, path] of examples) {
    expect(
      await readPublishedArchiveAttachment(path, config, fetcher),
      path,
    ).toBe(true);
    const sent = calls.at(-1)!;
    expect(sent.pathname).toBe(`/rest/v1/${collection}`);
    expect(sent.searchParams.get("archive_path")).toBe(`eq.${path}`);
    expect(sent.searchParams.getAll("archive_path")).toHaveLength(1);
    expect([...sent.searchParams.keys()].sort()).toEqual([
      "archive_path",
      "content_scope",
      "limit",
      "published",
      "select",
      "year",
    ]);
    expect(sent.search).not.toContain("%22");
    if (path.includes(" ")) {
      expect(sent.search).toContain("+");
      expect(sent.search).toContain("%28");
      expect(sent.search).toContain("%29");
    }
  }
  const path = examples[0][1];
  const quoted = new URL(calls[0]);
  quoted.searchParams.set("archive_path", `eq.${JSON.stringify(path)}`);
  expect(await (await fetcher(quoted.href, {})).json()).toEqual([]);
  const original = { ...records[0] };
  for (const change of [
    { published: false },
    { content_scope: "executive" },
    { year: 2025 },
    { archive_path: "Resolution/2026/Other.pdf" },
  ]) {
    Object.assign(records[0], original, change);
    expect(await readPublishedArchiveAttachment(path, config, fetcher)).toBe(
      false,
    );
  }
});

test("unsafe paths and unavailable or malformed publication responses fail closed", async () => {
  const config = {
    url: "https://fixture.supabase.test",
    key: "sb_publishable_test",
  };
  let calls = 0;
  const untouched: ContentFetch = async () => {
    calls++;
    return Response.json([]);
  };
  expect(
    await readPublishedArchiveAttachment(
      "Resolution/2026/../Private.pdf",
      config,
      untouched,
    ),
  ).toBe(false);
  expect(calls).toBe(0);
  for (const response of [
    new Response("unavailable", { status: 503 }),
    Response.json({ published: true }),
    Response.json([null]),
    Response.json([{}, {}]),
  ])
    await expect(
      readPublishedArchiveAttachment(
        "Resolution/2026/RN2212026.pdf",
        config,
        async () => response,
      ),
    ).rejects.toThrow();
});

test("Minutes and Agenda publication uses exact published undeleted Legislative document rows", async () => {
  const config = {
    url: "https://fixture.supabase.test",
    key: "sb_publishable_test",
  };
  for (const [type, path] of [
    ["minutes", "Minutes/2026/MINUTE19102026.pdf"],
    ["agenda", "Agenda/2026/AGENDA19102026.pdf"],
  ] as const) {
    const row = {
      id: `published-${type}`,
      archive_path: path,
      document_type: type,
      date: "2026-10-19",
      deleted_at: null,
      published: true,
      content_scope: "legislative",
    };
    let current: unknown = row;
    const calls: { url: URL; init: RequestInit }[] = [];
    const request: ContentFetch = async (input, init) => {
      calls.push({ url: new URL(input), init });
      return Response.json([current]);
    };
    expect(await readPublishedArchiveAttachment(path, config, request)).toBe(
      true,
    );
    for (const change of [
      { published: false },
      { deleted_at: "2026-12-04T00:00:00Z" },
      { deleted_at: undefined },
      { content_scope: "executive" },
      { document_type: type === "minutes" ? "agenda" : "minutes" },
      { document_type: "executive-order" },
      { date: "2025-10-19" },
      { date: "2026-02-30" },
      { date: "2026-10-19T00:00:00Z" },
      { archive_path: path.replace("2026/", "2025/") },
    ]) {
      current = { ...row, ...change };
      expect(
        await readPublishedArchiveAttachment(path, config, request),
        JSON.stringify(change),
      ).toBe(false);
    }
    for (const { url, init } of calls) {
      expect(url.pathname).toBe("/rest/v1/municipal_documents");
      expect(url.searchParams.get("archive_path")).toBe(`eq.${path}`);
      expect(url.searchParams.get("document_type")).toBe(`eq.${type}`);
      expect(url.searchParams.get("deleted_at")).toBe("is.null");
      expect(url.searchParams.getAll("date")).toEqual([
        "gte.2026-01-01",
        "lte.2026-12-31",
      ]);
      expect(url.searchParams.has("year")).toBe(false);
      expect(url.searchParams.get("published")).toBe("eq.true");
      expect(url.searchParams.get("content_scope")).toBe("eq.legislative");
      expect(url.searchParams.get("limit")).toBe("1");
      expect(init.cache).toBe("no-store");
      expect(init.redirect).toBe("error");
      const headers = new Headers(init.headers);
      expect(headers.get("apikey")).toBe(config.key);
      expect(headers.has("authorization")).toBe(false);
      expect(headers.has("cookie")).toBe(false);
    }
  }
});
