import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { documentNumberForDisplay } from "../../lib/legislative/document-number";
import {
  normalizeSiteSearch,
  readSiteSearch,
  siteSearchHref,
  type SearchRecord,
} from "../../lib/search/site-search";

const config = { url: "https://search.test", key: "sb_publishable_test" };
function source(rows: SearchRecord[], cap = 25) {
  const calls: { url: URL; init: RequestInit }[] = [];
  return {
    calls,
    request: async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, init });
      const pattern = new RegExp(
        url.searchParams.get("search_text")!.slice(7),
        "i",
      );
      const matching = rows.filter((row) =>
        pattern.test(`${row.title} ${row.category} ${row.description}`),
      );
      const offset = Number(url.searchParams.get("offset"));
      const limit = Math.min(cap, Number(url.searchParams.get("limit")));
      return new Response(
        JSON.stringify(matching.slice(offset, offset + limit)),
        {
          headers: {
            "content-range": `${offset}-${offset + limit - 1}/${matching.length}`,
          },
        },
      );
    },
  };
}
const records: SearchRecord[] = Array.from({ length: 87 }, (_, i) => ({
  id: `res-${i}`,
  title: `Resolution No. ${i}-2020: Road improvements`,
  category: "Resolution",
  href: `/legislative/resolutions/${i}`,
  description: `Approved road project ${i}`,
}));

test("an empty global search reads no content, including whitespace-only queries", async () => {
  const fixture = source(records);
  for (const q of [undefined, "", "   "])
    expect(
      await readSiteSearch(config, { q, page: "200" }, fixture.request),
    ).toEqual({
      records: [],
      query: "",
      page: 1,
      pageSize: 25,
      total: 0,
    });
  expect(fixture.calls).toEqual([]);
});

test("global search filters before paging with exact counts and necessary display columns only", async () => {
  const fixture = source(records);
  const result = await readSiteSearch(
    config,
    { q: "Road", page: "2" },
    fixture.request,
  );
  expect(result).toMatchObject({
    total: 87,
    page: 2,
    pageSize: 25,
    query: "Road",
  });
  expect(result.records).toEqual(records.slice(25, 50));
  expect(fixture.calls).toHaveLength(1);
  const { url, init } = fixture.calls[0];
  expect(url.pathname).toBe("/rest/v1/portal_search_records");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    select: "id,title,category,href,description",
    search_text: "imatch.Road",
    order:
      "source_group.asc,source_date.desc.nullslast,sort_order.asc,source_key.asc",
    limit: "25",
    offset: "25",
  });
  expect(init.cache).toBe("no-store");
  expect(init.headers).toMatchObject({
    Prefer: "count=exact",
    apikey: config.key,
  });
});

test("literal punctuation, wildcards and cross-field phrases retain the original includes semantics", async () => {
  const fixture = source([
    {
      id: "literal",
      title: 'A (100%_*) road, "plan"',
      category: "Ordinance",
      href: "/legislative/ordinances/literal",
      description: "A B [C] \\ D",
    },
    ...records,
  ]);
  for (const q of ["(100%_*)", 'road, "plan" Ordinance A', "[C] \\ D"])
    expect(
      (await readSiteSearch(config, { q }, fixture.request)).records.map(
        (row) => row.id,
      ),
    ).toEqual(["literal"]);
  expect(
    (await readSiteSearch(config, { q: "missing.*|Road" }, fixture.request))
      .total,
  ).toBe(0);
});

test("row caps and out-of-range pages never skip results or download all matching rows", async () => {
  const capped = source(records, 7);
  expect(
    (await readSiteSearch(config, { q: "Road", page: "2" }, capped.request))
      .records,
  ).toEqual(records.slice(25, 50));
  expect(capped.calls.map(({ url }) => url.searchParams.get("offset"))).toEqual(
    ["25", "32", "39", "46"],
  );
  expect(
    capped.calls.every(
      ({ url }) => Number(url.searchParams.get("limit")) <= 25,
    ),
  ).toBe(true);
  const fixture = source(records);
  const result = await readSiteSearch(
    config,
    { q: "Road", page: "200" },
    fixture.request,
  );
  expect(result).toMatchObject({
    page: 4,
    total: 87,
    records: records.slice(75),
  });
  expect(
    fixture.calls.map(({ url }) => url.searchParams.get("offset")),
  ).toEqual(["4975", "75"]);
});

test("search surfaces database rollout, access and malformed-response errors without a full dataset fallback", async () => {
  await expect(
    readSiteSearch(
      config,
      { q: "Road" },
      async () => new Response("{}", { status: 404 }),
    ),
  ).rejects.toThrow("migration 049");
  await expect(
    readSiteSearch(
      config,
      { q: "Road" },
      async () => new Response("{}", { status: 403 }),
    ),
  ).rejects.toThrow("HTTP 403");
  await expect(
    readSiteSearch(config, { q: "Road" }, async () => new Response("[]")),
  ).rejects.toThrow("accurate result count");
  await expect(
    readSiteSearch(
      config,
      { q: "Road" },
      async () =>
        new Response("[]", { headers: { "content-range": "0-0/20" } }),
    ),
  ).rejects.toThrow("Incomplete municipal search");
  const row = {
    ...records[0],
    pdf_url: "https://files.test/document.pdf",
    rich_body: { private: true },
    content: "Long undisplayed body",
  };
  expect(
    (await readSiteSearch(config, { q: "Road" }, source([row]).request))
      .records,
  ).toEqual([records[0]]);
});

test("search URLs encode values, reset paging and bound invalid requests", () => {
  expect(siteSearchHref({ q: "  Budget & Roads  ", page: "2" })).toBe(
    "/search?q=Budget+%26+Roads&page=2",
  );
  expect(siteSearchHref({ page: "2" })).toBe("/search");
  for (const page of ["0", "-1", "bad", "1.5", "99999999999999999999999999"])
    expect(normalizeSiteSearch({ q: "Road", page }).page).toBe(1);
});

test.describe("migration 049 real PostgreSQL views", () => {
  let db: PGlite;
  let snapshot: unknown;
  test.beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      grant usage on schema public to anon,authenticated;
      create table public.news(id text primary key,slug text,title text,excerpt text,published boolean,public_visible boolean,sort_order integer,content text[]);
      create table public.officials(id text primary key,name text,published boolean);
      create table public.ordinances(id text primary key,number text,title text,date_approved date,year integer,status text,approval_mode text,
        term_id uuid,content_scope text,published boolean,public_visible boolean,sort_order integer,author text,co_author text,
        author_id text,co_author_id text,co_author_2_id text,summary text,pdf_url text);
      create table public.resolutions(like public.ordinances including all);
      create table public.services(id text primary key,name text,description text,published boolean,public_visible boolean,sort_order integer,body text);
      alter table public.news enable row level security; alter table public.officials enable row level security;
      alter table public.ordinances enable row level security; alter table public.resolutions enable row level security; alter table public.services enable row level security;
      grant select on public.news,public.officials,public.ordinances,public.resolutions,public.services to anon,authenticated;
      create policy published_read on public.news for select to anon,authenticated using(published and public_visible);
      create policy published_read on public.officials for select to anon,authenticated using(published);
      create policy published_read on public.ordinances for select to anon,authenticated using(published and public_visible);
      create policy published_read on public.resolutions for select to anon,authenticated using(published and public_visible);
      create policy published_read on public.services for select to anon,authenticated using(published and public_visible);
      create view public.published_news with(security_barrier=true) as select * from public.news where published and public_visible;
      grant select on public.published_news to anon,authenticated;
      insert into public.news values('news-z','road-news','Road announcement','News excerpt',true,true,1,array['Undisplayed secret body']),
        ('news-hidden','hidden-news','Road hidden news','Hidden excerpt',true,false,2,'{}'),
        ('news-draft','draft-news','Road draft news','Draft excerpt',false,true,3,'{}');
      insert into public.officials values('author','Visible Author',true),('first','  Shared Name  ',true),('second','Shared Name',true),('hidden','Hidden Author',false);
      insert into public.ordinances(id,number,title,date_approved,year,status,approval_mode,content_scope,published,public_visible,sort_order,author,co_author,author_id,co_author_id,co_author_2_id,summary,pdf_url) values
        ('ord-latest',' 007-2020 ','Road plan','2020-12-01',2020,'Approved','authored','legislative',true,true,99,'STALE AUTHOR','STALE COAUTHOR','author','first','second','Approval summary','https://files.test/secret.pdf'),
        ('ord-old','008','Road safety','2019-01-01',2019,'Approved','mass_motion','legislative',true,true,1,'Stale mass author','Stale mass coauthor',null,null,null,'Older summary',null),
        ('ord-hidden','009','Road hidden','2020-01-01',2020,'Approved','authored','legislative',true,false,1,'Hidden official',null,null,null,null,'Hidden body',null),
        ('ord-draft','010','Road draft','2020-01-01',2020,'Approved','authored','legislative',false,true,1,'Draft official',null,null,null,null,'Draft body',null),
        ('ord-private-author','011','Road author visibility','2020-01-01',2020,'Approved','authored','legislative',true,true,1,'Legacy hidden name','Stale coauthor','hidden',null,null,'Public summary',null),
        ('ord-executive','012','Road Executive scope','2020-01-01',2020,'Approved','authored','executive',true,true,1,'Legacy author',null,null,null,null,'Public other scope',null);
      insert into public.resolutions select 'res-1','003','Road resolution','2020-10-01',2020,'Approved','authored',null,'legislative',true,true,1,'Legacy author',null,null,null,null,'Resolution summary',null;
      insert into public.services values('service','Road permits','Municipal service description',true,true,1,'Undisplayed service body'),
        ('service-hidden','Road hidden service','Hidden department',true,false,2,'Private body');
    `);
    await db.query("update ordinances set number=$1 where id='ord-latest'", [
      "\t\u00a0 007-2020 \ufeff",
    ]);
    await db.query("update officials set name=$1 where id='first'", [
      "\t\u00a0 Shared Name \ufeff",
    ]);
    snapshot = (
      await db.query(
        "select * from (select 'ordinances' kind,to_jsonb(r) row from ordinances r union all select 'resolutions',to_jsonb(r) from resolutions r union all select 'news',to_jsonb(r) from news r union all select 'services',to_jsonb(r) from services r) saved order by kind,row::text",
      )
    ).rows;
    await db.exec(
      readFileSync(
        "supabase/migrations/202612290049_public_site_search.sql",
        "utf8",
      ),
    );
  });
  test.afterAll(async () => await db.close());

  test("migration only adds views and preserves every stored row", async () => {
    expect(
      (
        await db.query(
          "select * from (select 'ordinances' kind,to_jsonb(r) row from ordinances r union all select 'resolutions',to_jsonb(r) from resolutions r union all select 'news',to_jsonb(r) from news r union all select 'services',to_jsonb(r) from services r) saved order by kind,row::text",
        )
      ).rows,
    ).toEqual(snapshot);
    expect(
      (
        await db.query<{ relname: string; reloptions: string[] }>(
          "select relname,reloptions from pg_class where relname in ('portal_search_records','ordinance_directory') order by relname",
        )
      ).rows.every((row) => row.reloptions.includes("security_invoker=true")),
    ).toBe(true);
    for (const role of ["anon", "authenticated"])
      for (const name of ["portal_search_records", "ordinance_directory"])
        expect(
          (
            await db.query<{ permitted: boolean }>(
              `select has_table_privilege($1,$2,'INSERT,UPDATE,DELETE') permitted`,
              [role, name],
            )
          ).rows[0].permitted,
        ).toBe(false);
  });

  test("invoker RLS hides drafts and restricted records while preserving live text and source ordering", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        const rows = (
          await db.query<SearchRecord & { search_text: string }>(
            "select * from portal_search_records where search_text ~* 'road' order by source_group,source_date desc nulls last,sort_order,source_key",
          )
        ).rows;
        expect(rows.map((row) => row.id)).toEqual([
          "road-news",
          "ord-ord-latest",
          "ord-ord-executive",
          "ord-ord-private-author",
          "ord-ord-old",
          "res-res-1",
          "service",
        ]);
        expect(rows[1].title).toBe(
          `Ordinance No. ${documentNumberForDisplay(" 007-2020 ", 2020)}: Road plan`,
        );
        expect(
          rows.every(
            (row) =>
              row.search_text ===
              `${row.title} ${row.category} ${row.description}`,
          ),
        ).toBe(true);
        expect(
          rows.some((row) =>
            Object.keys(row).some((key) =>
              ["pdf_url", "content", "body", "rich_body"].includes(key),
            ),
          ),
        ).toBe(false);
        expect(
          (
            await db.query(
              "select id from portal_search_records where search_text ~* 'Undisplayed' or search_text ~* 'secret.pdf'",
            )
          ).rows,
        ).toEqual([]);
        expect(
          (
            await db.query(
              "select id from portal_search_records where search_text ~* 'plan Ordinance Approval'",
            )
          ).rows,
        ).toEqual([{ id: "ord-ord-latest" }]);
      } finally {
        await db.exec("reset role");
      }
    }
    await db.exec(
      "update news set excerpt='Freshly published replacement' where id='news-z';set role anon",
    );
    try {
      expect(
        (
          await db.query(
            "select id from portal_search_records where search_text ~* 'Freshly published'",
          )
        ).rows,
      ).toEqual([{ id: "road-news" }]);
    } finally {
      await db.exec("reset role");
    }
  });

  test("ordinance directory matches resolved authorship, hides inaccessible names and de-duplicates coauthors", async () => {
    await db.exec("set role anon");
    try {
      const rows = (
        await db.query<{
          id: string;
          search_text: string;
          author_record: unknown;
        }>("select * from ordinance_directory order by id")
      ).rows;
      expect(rows.map((row) => row.id)).toEqual([
        "ord-latest",
        "ord-old",
        "ord-private-author",
      ]);
      expect(rows.find((row) => row.id === "ord-latest")!.search_text).toBe(
        "007-2020 Road plan Visible Author Shared Name",
      );
      expect(rows.find((row) => row.id === "ord-old")!.search_text).toBe(
        "008-2019 Road safety Mass motion",
      );
      expect(
        rows.find((row) => row.id === "ord-private-author")!.author_record,
      ).toBeNull();
      expect(
        (
          await db.query(
            "select id from ordinance_directory where search_text ~* 'STALE|Hidden Author|Legacy hidden'",
          )
        ).rows,
      ).toEqual([]);
    } finally {
      await db.exec("reset role");
    }
  });
});
