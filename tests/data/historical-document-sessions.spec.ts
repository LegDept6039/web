import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const migration = "202612280045_historical_document_sessions.sql";
const user = "00000000-0000-4000-8000-000000000001";
const terms = {
  ancient: "10000000-0000-4000-8000-000000000001",
  past: "10000000-0000-4000-8000-000000000002",
  current: "10000000-0000-4000-8000-000000000003",
  future: "10000000-0000-4000-8000-000000000004",
};
const tables = ["ordinances", "resolutions"] as const;
type Table = (typeof tables)[number];
let db: PGlite;
let office: string;
let preserved: Awaited<ReturnType<typeof snapshot>>;
const committees = new Map<string, string>();

async function snapshot() {
  const data: Record<string, unknown> = {};
  for (const { schemaname, tablename } of (
    await db.query<{ schemaname: string; tablename: string }>(
      "select schemaname,tablename from pg_tables where schemaname in ('public','auth','storage') order by schemaname,tablename",
    )
  ).rows)
    data[`${schemaname}.${tablename}`] = (
      await db.query(
        `select to_jsonb(r) row from "${schemaname}"."${tablename}" r order by to_jsonb(r)::text`,
      )
    ).rows;
  return {
    data,
    policies: (
      await db.query(
        "select * from pg_policies order by schemaname,tablename,policyname",
      )
    ).rows,
    triggers: (
      await db.query(
        "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
      )
    ).rows,
    constraints: (
      await db.query(
        "select conrelid::regclass::text relation,conname,pg_get_constraintdef(oid) definition from pg_constraint where connamespace='public'::regnamespace order by relation,conname",
      )
    ).rows,
    grants: (
      await db.query(
        "select * from information_schema.role_table_grants where table_schema in ('public','auth','storage') order by table_schema,table_name,grantee,privilege_type",
      )
    ).rows,
  };
}

async function document(
  table: Table,
  id: string,
  date: string | null,
  extra: Record<string, unknown> = {},
) {
  const term =
    date && date < "1989-07-01"
      ? terms.ancient
      : date && date < "2025-07-01"
        ? terms.past
        : date && date < "2028-07-01"
          ? terms.current
          : terms.future;
  const row = {
    id,
    number: id,
    title: `Document ${id}`,
    date_approved: date,
    year: Number(date?.slice(0, 4) || 2024),
    author: "",
    status: "Approved",
    summary: "Full historical body",
    office_id: office,
    content_scope: "legislative",
    approval_mode: "mass_motion",
    committee_id: committees.get(term),
    ...extra,
  };
  return db.query(
    `insert into ${table}(${Object.keys(row).join(",")}) values(${Object.keys(
      row,
    )
      .map((_, i) => `$${i + 1}`)
      .join(",")}) returning session_id,term_id,date_approved::text,year`,
    Object.values(row),
  );
}

test.beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;grant usage on schema auth to anon,authenticated,service_role;
    create table auth.users(id uuid primary key,email text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create schema storage;grant usage on schema storage to anon,authenticated;
    create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;
    grant select,insert,delete on storage.objects to authenticated;grant select on storage.objects to anon;
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create policy public_media_read on storage.objects for select to anon,authenticated using(bucket_id='municipal-media');`);
  for (const file of readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql") && f < migration)
    .sort()) {
    if (file === "202609300002_media.sql") continue;
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    if (file === "202610010005_legislative_modules.sql")
      await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  }
  office = (
    await db.query<{ id: string }>(
      "select id from departments where slug='legislative-access'",
    )
  ).rows[0].id;
  await db.query("insert into auth.users values($1,'historical@test.local')", [
    user,
  ]);
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [user],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  for (const [id, name, start, end] of [
    [terms.ancient, "Earlier council", "1986-07-01", "1989-06-30"],
    [terms.past, "16th", "2022-07-01", "2025-06-30"],
    [terms.current, "17th", "2025-07-01", "2028-06-30"],
    [terms.future, "18th", "2028-07-01", "2031-06-30"],
  ]) {
    await db.query(
      "insert into legislative_terms(id,name,start_date,end_date) values($1,$2,$3,$4)",
      [id, name, start, end],
    );
    committees.set(
      id,
      (
        await db.query<{ id: string }>(
          "select id from committees where term_id=$1 order by id limit 1",
          [id],
        )
      ).rows[0].id,
    );
  }
  for (const [id, role, term] of [
    ["historical-sb", "SANGGUNIANG_BAYAN", terms.past],
    ["historical-vice", "MUNICIPAL_VICE_MAYOR", terms.past],
    ["current-sb", "SANGGUNIANG_BAYAN", terms.current],
  ])
    await db.query(
      "insert into officials(id,name,role,description,branch,legislative_role,office_id,content_scope,term_id) values($1,$1,'Official','','legislative',$2,$3,'legislative',$4)",
      [id, role, office, term],
    );
  for (const [id, date] of [
    ["historical-single", "2024-11-16"],
    ["historical-regular", "2024-11-18"],
    ["historical-special", "2024-11-18"],
    ["modern-single", "2025-08-08"],
    ["modern-regular", "2025-08-09"],
    ["modern-special", "2025-08-09"],
  ]) {
    const position = (
      await db.query<{ position: number }>(
        "select coalesce(max(sort_order),0)+1 position from sessions where office_id=$1 and published",
        [office],
      )
    ).rows[0].position;
    await db.query(
      "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,sort_order) values($1,$1,'1',$2,'Regular session','',array[]::text[],'/images/department-placeholder.svg',$3,'legislative',$4)",
      [id, date, office, position],
    );
  }
  for (const table of tables)
    await document(table, `preserved-${table}`, "2024-11-16", {
      session_id: "historical-single",
      archive_path: `${table === "ordinances" ? "Ordinance" : "Resolution"}/2024/preserved.pdf`,
    });
  await db.exec(
    "reset role;select set_config('request.jwt.claim.sub','',false)",
  );
  preserved = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});
test.afterAll(async () => await db.close());
test.beforeEach(async () => {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
});
test.afterEach(
  async () =>
    await db.exec(
      "reset role;select set_config('request.jwt.claim.sub','',false)",
    ),
);

test("045 preserves all rows, links, files, timestamps, constraints, triggers and access", async () => {
  await db.exec(
    "reset role;select set_config('request.jwt.claim.sub','',false)",
  );
  expect(await snapshot()).toEqual(preserved);
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
  expect(await snapshot()).toEqual(preserved);
});

test("historical SQL seeds need no session even with zero, one or multiple matching sessions", async () => {
  for (const table of tables)
    for (const date of [
      "1988-01-01",
      "2024-05-01",
      "2024-11-16",
      "2024-11-18",
      "2025-06-30",
    ]) {
      const result = await document(table, `${table}-${date}`, date);
      expect(result.rows).toEqual([
        {
          session_id: null,
          term_id: date < "1989-07-01" ? terms.ancient : terms.past,
          date_approved: date,
          year: Number(date.slice(0, 4)),
        },
      ]);
    }
});

test("17th term, later terms and dates before 1988 still require a matching session", async () => {
  for (const table of tables) {
    for (const date of ["1987-12-31", "2025-07-01", "2028-07-01"])
      await expect(
        document(table, `${table}-missing-${date}`, date),
      ).rejects.toThrow("No matching session");
    expect(
      (await document(table, `${table}-modern-auto`, "2025-08-08")).rows[0],
    ).toMatchObject({ session_id: "modern-single", term_id: terms.current });
    await expect(
      document(table, `${table}-modern-multiple`, "2025-08-09"),
    ).rejects.toThrow("Multiple sessions");
    expect(
      (
        await document(table, `${table}-modern-choice`, "2025-08-09", {
          session_id: "modern-special",
        })
      ).rows[0],
    ).toMatchObject({ session_id: "modern-special" });
  }
});

test("supplied historical links remain validated and saved links survive edits", async () => {
  for (const table of tables) {
    for (const session_id of [
      "modern-single",
      "historical-regular",
      "missing-session",
    ])
      await expect(
        document(table, `${table}-bad-${session_id}`, "2024-11-16", {
          session_id,
        }),
      ).rejects.toThrow("Session must match");
    expect(
      (
        await document(table, `${table}-historical-choice`, "2024-11-18", {
          session_id: "historical-special",
        })
      ).rows[0],
    ).toMatchObject({ session_id: "historical-special" });
    expect(
      (
        await db.query(
          `update ${table} set summary='Edited body' where id=$1 returning session_id`,
          [`preserved-${table}`],
        )
      ).rows,
    ).toEqual([{ session_id: "historical-single" }]);
    expect(
      (
        await db.query(
          `update ${table} set session_id=null where id=$1 returning session_id`,
          [`preserved-${table}`],
        )
      ).rows,
    ).toEqual([{ session_id: null }]);
  }
});

test("historical exception retains author, term, date and year validation", async () => {
  for (const table of tables) {
    await expect(
      document(table, `${table}-vice`, "2024-05-01", {
        approval_mode: "authored",
        author_id: "historical-vice",
      }),
    ).rejects.toThrow("Sangguniang Bayan");
    await expect(
      document(table, `${table}-wrong-author-term`, "2024-05-01", {
        approval_mode: "authored",
        author_id: "current-sb",
      }),
    ).rejects.toThrow("same Legislative Term");
    await expect(
      document(table, `${table}-wrong-committee-term`, "2024-05-01", {
        committee_id: committees.get(terms.current),
      }),
    ).rejects.toThrow("same Legislative Term");
    await expect(
      document(table, `${table}-uncovered-date`, "2021-01-01"),
    ).rejects.toThrow("No Legislative Term");
    await expect(document(table, `${table}-no-date`, null)).rejects.toThrow();
    await expect(
      document(table, `${table}-wrong-year`, "2024-05-01", { year: 2023 }),
    ).rejects.toThrow();
    expect(
      (
        await document(table, `${table}-authored`, "2024-05-01", {
          approval_mode: "authored",
          author_id: "historical-sb",
        })
      ).rows[0],
    ).toMatchObject({ session_id: null, term_id: terms.past });
  }
});

test("historical agendas and minutes still require sessions", async () => {
  for (const type of ["agenda", "minutes"])
    await expect(
      db.query(
        "insert into municipal_documents(id,title,date,description,document_type,session_id,office_id,content_scope) values($1,$1,'2024-05-01','Body',$2,null,$3,'legislative')",
        [`historical-${type}`, type, office],
      ),
    ).rejects.toThrow("No matching session");
});
