import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { readNewsSummaries } from "../../lib/news/listing";
import { readSessionPage } from "../../lib/legislative/session-directory";
import { readResolutionArchive } from "../../lib/legislative/resolution-archive";
import type { ContentFetch } from "../../lib/content/supabase";

const config = {
  url: "https://example.supabase.co",
  key: "sb_publishable_test",
};
test("public detail APIs target one identity and never load a whole directory", async () => {
  const calls: unknown[][] = [];
  const fixtureModule: Record<string, (...args: string[]) => Promise<unknown>> =
    {};
  const dependencies: Record<string, unknown> = {
    react: { cache: (fn: unknown) => fn },
    "next/server": { connection: async () => {} },
    "@/lib/content/config": {},
    "@/lib/news/listing": {},
    "@/lib/legislative/session-records": {},
    "@/lib/content/repository": {
      getCollection: async (...args: unknown[]) => {
        calls.push(args);
        return args[0] === "news"
          ? [{ slug: "published-story", source: { name: "Saved source" } }]
          : [];
      },
    },
  };
  runInNewContext(
    ts.transpileModule(readFileSync("lib/api/index.ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports: fixtureModule,
      require: (name: string) => dependencies[name],
    },
  );
  await fixtureModule.getOrdinance("ordinance-id");
  await fixtureModule.getService("service-id");
  await fixtureModule.getArticle("published-story");
  expect(calls).toEqual([
    ["ordinances", { id: "ordinance-id" }, 1],
    ["services", { id: "service-id" }, 1],
    ["news", { slug: "published-story" }, 1],
  ]);
  await fixtureModule.getOrdinance("invalid/id");
  await fixtureModule.getService("invalid/id");
  await fixtureModule.getArticle("invalid/slug");
  expect(calls).toHaveLength(3);
});
function json(rows: unknown[], total = rows.length, offset = 0, status = 200) {
  return Response.json(rows, {
    status,
    headers: {
      "content-range": `${rows.length ? `${offset}-${offset + rows.length - 1}` : "*"}/${total}`,
    },
  });
}

test("render cache deduplicates equivalent filter objects but separates scope, null and limit", async () => {
  const calls: unknown[][] = [];
  const fixtureModule: {
    getCollection?: (...args: unknown[]) => Promise<unknown>;
  } = {};
  const dependencies: Record<string, unknown> = {
    "server-only": {},
    react: {
      cache: (fn: (...args: unknown[]) => unknown) => {
        const saved: { args: unknown[]; result: unknown }[] = [];
        return (...args: unknown[]) => {
          const previous = saved.find(
            (entry) =>
              entry.args.length === args.length &&
              entry.args.every((value, index) => Object.is(value, args[index])),
          );
          if (previous) return previous.result;
          const result = fn(...args);
          saved.push({ args, result });
          return result;
        };
      },
    },
    "next/server": { connection: async () => {} },
    "./config": {
      readContentConfig: () => ({ source: "supabase", supabase: config }),
    },
    "./mock": {},
    "./supabase": {
      readSupabaseCollection: async (...args: unknown[]) => {
        calls.push(args);
        return [];
      },
    },
  };
  runInNewContext(
    ts.transpileModule(readFileSync("lib/content/repository.ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports: fixtureModule,
      process: { env: {} },
      fetch: () => {},
      require: (name: string) => dependencies[name],
    },
  );
  await Promise.all([
    fixtureModule.getCollection!("sessions", { id: "one", term_id: "term" }, 1),
    fixtureModule.getCollection!("sessions", { term_id: "term", id: "one" }, 1),
  ]);
  expect(calls).toHaveLength(1);
  await fixtureModule.getCollection!(
    "sessions",
    { id: "one", term_id: null },
    1,
  );
  await fixtureModule.getCollection!("sessions", { id: "one" }, 1);
  await fixtureModule.getCollection!("sessions", { id: "one" }, 2);
  expect(calls).toHaveLength(4);
});

test("news cards omit bodies and galleries, follow row caps and count only once", async () => {
  const calls: { url: URL; init: RequestInit }[] = [];
  const request: ContentFetch = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init });
    const offset = Number(parsed.searchParams.get("offset"));
    const rows = Array.from(
      { length: Math.min(2, 5 - offset) },
      (_, index) => ({
        id: `news-${offset + index}`,
        slug: `news-${offset + index}`,
        title: "News",
        category: "Health",
        date: "2026-12-01",
        excerpt: "Excerpt",
        image: "/image.png",
        is_sample: false,
      }),
    );
    return json(rows, 5, offset);
  };
  const records = await readNewsSummaries(config, request);
  expect(records).toHaveLength(5);
  expect(calls).toHaveLength(3);
  for (const { url, init } of calls) {
    expect(url.pathname).toBe("/rest/v1/published_news");
    expect(url.searchParams.get("published")).toBe("eq.true");
    expect(url.searchParams.get("select")).not.toMatch(
      /(?:^|,)content(?:,|$)|rich_body|gallery_images/,
    );
    expect(init.cache).toBe("no-store");
  }
  expect(
    calls.map(({ init }) => new Headers(init.headers).get("prefer")),
  ).toEqual(["count=exact", null, null]);
  expect(records[0]).not.toHaveProperty("content");
  expect(records[0]).not.toHaveProperty("richBody");
  expect(records[0]).not.toHaveProperty("galleryImages");
});

test("department news stays office-scoped across every thin page and observes new publications", async () => {
  const calls: URL[] = [];
  let title = "Original office update";
  const request: ContentFetch = async (url, init) => {
    const parsed = new URL(url);
    calls.push(parsed);
    expect(parsed.searchParams.get("office_id")).toBe("eq.health-office");
    expect(parsed.searchParams.get("published")).toBe("eq.true");
    expect(parsed.searchParams.get("select")).not.toMatch(
      /(?:^|,)content(?:,|$)|rich_body|gallery_images/,
    );
    expect(init?.cache).toBe("no-store");
    const offset = Number(parsed.searchParams.get("offset"));
    return json(
      offset < 3
        ? [
            {
              id: `office-news-${offset}`,
              slug: `office-news-${offset}`,
              title,
              category: "Health",
              date: "2026-12-29",
              excerpt: "Saved excerpt",
              image: "/image.png",
              office_id: "health-office",
              content_scope: "executive",
              is_sample: false,
            },
          ]
        : [],
      3,
      offset,
    );
  };
  const initial = await readNewsSummaries(
    config,
    request,
    undefined,
    "health-office",
  );
  expect(initial).toHaveLength(3);
  expect(initial.every((article) => article.officeId === "health-office")).toBe(
    true,
  );
  expect(calls.map((url) => url.searchParams.get("offset"))).toEqual([
    "0",
    "1",
    "2",
  ]);
  title = "Newly published office update";
  const refreshed = await readNewsSummaries(
    config,
    request,
    undefined,
    "health-office",
  );
  expect(refreshed[0].title).toBe(title);
  expect(refreshed[0]).not.toHaveProperty("content");
});

test("sessions fetch only one date-ordered page and fill a lower server row cap", async () => {
  const calls: URL[] = [];
  const request: ContentFetch = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed);
    expect(parsed.searchParams.get("term_id")).toBe("eq.current-term");
    expect(parsed.searchParams.get("order")).toBe("date.desc,id.asc");
    expect(parsed.searchParams.get("select")).toBe(
      "id,name,number,type,date,description",
    );
    const offset = Number(parsed.searchParams.get("offset"));
    const limit = Math.min(
      3,
      Number(parsed.searchParams.get("limit")),
      28 - offset,
    );
    return json(
      Array.from({ length: Math.max(0, limit) }, (_, index) => ({
        id: `session-${offset + index}`,
        name: "Session",
        number: String(offset + index),
        type: "Regular session",
        date: "2026-12-01",
        description: "Description",
      })),
      28,
      offset,
      offset >= 28 ? 416 : 200,
    );
  };
  const result = await readSessionPage("current-term", "2", config, request);
  expect(result.pagination).toMatchObject({
    page: 2,
    total: 28,
    start: 13,
    end: 24,
  });
  expect(result.sessions).toHaveLength(12);
  expect(calls.map((url) => url.searchParams.get("offset"))).toEqual([
    "12",
    "15",
    "18",
    "21",
  ]);
  expect(result.sessions[0]).not.toHaveProperty("agenda");
  expect(result.sessions[0]).not.toHaveProperty("image");
  calls.length = 0;
  expect(
    (await readSessionPage("current-term", "999", config, request)).pagination
      .page,
  ).toBe(3);
  expect(calls).toHaveLength(3);
  calls.length = 0;
  await readSessionPage("none", "1", config, request);
  expect(calls).toHaveLength(0);
});

test("ordinance concatenated search and grouped years stay bounded and never select attachments", async () => {
  const calls: URL[] = [];
  const request: ContentFetch = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed);
    if (parsed.pathname.endsWith("/legislative_archive_years")) {
      expect(parsed.searchParams.get("collection")).toBe("eq.ordinances");
      return json([{ year: 2011 }, { year: 2012 }]);
    }
    expect(parsed.pathname).toBe("/rest/v1/ordinance_directory");
    expect(parsed.searchParams.get("search_text")).toBe(
      "imatch.001-2011 A TITLE Author",
    );
    expect(parsed.searchParams.get("limit")).toBe("25");
    expect(parsed.searchParams.get("select")).not.toMatch(
      /summary|pdf_url|archive_path/,
    );
    return json([
      {
        id: "ordinance-one",
        number: "001",
        title: "A TITLE",
        date_approved: "2011-01-01",
        year: 2011,
        author: "Author",
        status: "Approved",
      },
    ]);
  };
  const result = await readResolutionArchive(
    { term: "all", q: "001-2011 A TITLE Author" },
    config,
    request,
    "ordinances",
  );
  expect(result.total).toBe(1);
  expect(result.years).toEqual([2012, 2011]);
  expect(calls).toHaveLength(2);
  expect(result.documents[0]).not.toHaveProperty("summary");
  expect(result.documents[0]).not.toHaveProperty("pdfUrl");
});

test("new archive views fail closed on permission errors instead of starting an unbounded fallback", async () => {
  const paths: string[] = [];
  await expect(
    readResolutionArchive(
      { term: "all", q: "water" },
      config,
      async (url) => {
        const path = new URL(url).pathname;
        paths.push(path);
        return path.endsWith("/legislative_archive_years")
          ? json([])
          : Response.json({ code: "42501" }, { status: 403 });
      },
      "ordinances",
    ),
  ).rejects.toThrow("HTTP 403");
  expect(paths).not.toContain("/rest/v1/ordinances");
});
