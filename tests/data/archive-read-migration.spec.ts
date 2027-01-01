import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

test("archive years and indexes preserve records and invoker RLS, including null terms and fresh publications", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      grant usage on schema public to anon,authenticated;
      create table ordinances(id text primary key,term_id uuid,year integer,date_approved date,published boolean,content_scope text,visible boolean);
      create table resolutions(like ordinances including all);
      alter table ordinances enable row level security; alter table resolutions enable row level security;
      grant select on ordinances,resolutions to anon,authenticated;
      create policy published_read on ordinances for select to anon,authenticated using(published and visible);
      create policy published_read on resolutions for select to anon,authenticated using(published and visible);
      insert into ordinances values('old',null,2000,'2000-01-01',true,'legislative',true),
        ('draft',null,2001,'2001-01-01',false,'legislative',true),
        ('hidden',null,2002,'2002-01-01',true,'legislative',false),
        ('exec',null,2003,'2003-01-01',true,'executive',true);
      insert into resolutions values('res',null,2000,'2000-01-01',true,'legislative',true);
    `);
    const snapshot = async () => ({
      rows: (
        await db.query(
          "select * from (select 'ordinances' as collection,to_jsonb(r) as row from ordinances r union all select 'resolutions',to_jsonb(r) from resolutions r) saved order by collection,row::text",
        )
      ).rows,
      policies: (
        await db.query(
          "select * from pg_policies order by tablename,policyname",
        )
      ).rows,
      triggers: (
        await db.query(
          "select tgname,tgenabled from pg_trigger where not tgisinternal order by tgname",
        )
      ).rows,
    });
    const before = await snapshot();
    await db.exec(
      readFileSync(
        "supabase/migrations/202612290048_legislative_archive_reads.sql",
        "utf8",
      ),
    );
    expect(await snapshot()).toEqual(before);
    expect(
      (
        await db.query(
          "select reloptions from pg_class where oid='legislative_archive_years'::regclass",
        )
      ).rows[0],
    ).toEqual({ reloptions: ["security_invoker=true"] });
    expect(
      (
        await db.query(
          "select indexname from pg_indexes where schemaname='public' and indexname like '%_public_%'",
        )
      ).rows,
    ).toHaveLength(6);
    await db.exec("set role anon");
    expect(
      (
        await db.query(
          "select collection,term_id,year from legislative_archive_years order by collection,year",
        )
      ).rows,
    ).toEqual([
      { collection: "ordinances", term_id: null, year: 2000 },
      { collection: "resolutions", term_id: null, year: 2000 },
    ]);
    await expect(
      db.exec("delete from legislative_archive_years"),
    ).rejects.toThrow();
    await db.exec(
      "reset role; update ordinances set published=true where id='draft'; set role authenticated",
    );
    expect(
      (
        await db.query(
          "select year from legislative_archive_years where collection='ordinances' order by year",
        )
      ).rows,
    ).toEqual([{ year: 2000 }, { year: 2001 }]);
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});
