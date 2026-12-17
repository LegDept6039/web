import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const migration = "202612170044_optional_legislative_term_name.sql";
const current = "10000000-0000-4000-8000-000000000001";
const users = {
  superadmin: "00000000-0000-4000-8000-000000000001",
  legislative: "00000000-0000-4000-8000-000000000002",
  executive: "00000000-0000-4000-8000-000000000003",
  viewer: "00000000-0000-4000-8000-000000000004",
};
let db: PGlite;
let office: string;
let preserved: Awaited<ReturnType<typeof snapshot>>;

async function as<T>(user: keyof typeof users | "anon", run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    user === "anon" ? "" : users[user],
  ]);
  await db.exec(`set role ${user === "anon" ? "anon" : "authenticated"}`);
  try {
    return await run();
  } finally {
    await db.exec(
      "reset role;select set_config('request.jwt.claim.sub','',false)",
    );
  }
}
async function records(table: string) {
  return (
    await db.query(
      `select to_jsonb(r) row from ${table} r order by to_jsonb(r)::text`,
    )
  ).rows;
}
async function snapshot() {
  const data: Record<string, unknown> = {};
  for (const row of (
    await db.query<{ schemaname: string; tablename: string }>(
      "select schemaname,tablename from pg_tables where schemaname in ('public','auth','storage') order by schemaname,tablename",
    )
  ).rows)
    data[`${row.schemaname}.${row.tablename}`] = await records(
      `"${row.schemaname}"."${row.tablename}"`,
    );
  return {
    data,
    policies: (
      await db.query(
        "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
      )
    ).rows,
    triggers: (
      await db.query(
        "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
      )
    ).rows,
    grants: (
      await db.query(
        "select * from information_schema.role_table_grants where table_schema in ('public','auth','storage') order by table_schema,table_name,grantee,privilege_type",
      )
    ).rows,
  };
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
  const executive = (
    await db.query<{ id: string }>(
      "select id from departments where department='executive' and active order by sort_order,id limit 1",
    )
  ).rows[0].id;
  for (const [name, id] of Object.entries(users))
    await db.query("insert into auth.users values($1,$2)", [
      id,
      `${name}@test.local`,
    ]);
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [users.superadmin],
  );
  await as("superadmin", async () => {
    for (const [user, role, assigned, level] of [
      ["legislative", "admin", office, "manager"],
      ["executive", "admin", executive, "manager"],
      ["viewer", "viewer", office, "viewer"],
    ])
      await db.query("select manage_staff($1,$2,true,$3,$4::jsonb,false)", [
        users[user as keyof typeof users],
        role,
        user,
        JSON.stringify([{ office_id: assigned, permission_level: level }]),
      ]);
    await db.query(
      "insert into legislative_terms(id,name,start_date,end_date) values($1,'17th','2025-07-01','2028-06-30')",
      [current],
    );
    const position = (
      await db.query<{ position: number }>(
        "select coalesce(max(sort_order),0)+1 position from sessions where office_id=$1 and published",
        [office],
      )
    ).rows[0].position;
    await db.query(
      "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,sort_order) values('linked-session','Linked session','1','2026-12-17','Regular session','',array[]::text[],'/images/department-placeholder.svg',$1,'legislative',$2)",
      [office, position],
    );
    await db.query(
      "insert into resolutions(id,number,title,date_approved,year,author,status,summary,office_id,content_scope,approval_mode,session_id,archive_path) values('linked-resolution','044','Retained resolution','2026-12-17',2026,'','Approved','Preserved body',$1,'legislative','mass_motion','linked-session','Resolution/2026/RN0442026.pdf')",
      [office],
    );
  });
  preserved = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});
test.afterAll(async () => await db.close());

test("044 preserves every existing row, timestamp, relationship, trigger and access rule", async () => {
  expect(await snapshot()).toEqual(preserved);
  expect(
    (
      await db.query(
        "select is_nullable,column_default from information_schema.columns where table_schema='public' and table_name='legislative_terms' and column_name='name'",
      )
    ).rows,
  ).toEqual([{ is_nullable: "NO", column_default: "''::text" }]);
});

test("omitted and blank names create terms and exactly one composition per catalog entry", async () => {
  await as("superadmin", async () => {
    const catalog = (
      await db.query<{ count: number }>(
        "select count(*)::integer count from committee_master",
      )
    ).rows[0].count;
    for (const [start, end, omitted] of [
      ["2028-07-01", "2031-06-30", true],
      ["2031-07-01", "2034-06-30", false],
    ] as const) {
      const term = (
        await db.query<{
          id: string;
          name: string;
          start_date: string;
          end_date: string;
        }>(
          omitted
            ? "insert into legislative_terms(start_date,end_date) values($1,$2) returning id,name,start_date::text,end_date::text"
            : "insert into legislative_terms(name,start_date,end_date) values('',$1,$2) returning id,name,start_date::text,end_date::text",
          [start, end],
        )
      ).rows[0];
      expect(term).toMatchObject({
        name: "",
        start_date: start,
        end_date: end,
      });
      expect(
        (
          await db.query(
            "select count(*)::integer count,count(distinct master_id)::integer unique_masters,bool_and(published and office_id=$2 and content_scope='legislative') valid from committees where term_id=$1",
            [term.id, office],
          )
        ).rows,
      ).toEqual([{ count: catalog, unique_masters: catalog, valid: true }]);
    }
  });
  await as("anon", async () => {
    expect(
      (
        await db.query(
          "select name from legislative_terms where name='' order by start_date",
        )
      ).rows,
    ).toEqual([{ name: "" }, { name: "" }]);
  });
});

test("name length, NOT NULL, date requirements, date order and inclusive nonoverlap remain enforced", async () => {
  await as("superadmin", async () => {
    const before = await records("public.legislative_terms");
    const committees = await records("public.committees");
    for (const [start, end] of [
      [null, "2037-06-30"],
      ["2034-07-01", null],
      ["2037-06-30", "2034-07-01"],
      ["2028-06-30", "2030-01-01"],
      ["2031-06-30", "2031-07-01"],
      ["2034-02-31", "2037-06-30"],
    ])
      await expect(
        db.query(
          "insert into legislative_terms(start_date,end_date) values($1,$2)",
          [start, end],
        ),
      ).rejects.toThrow();
    await expect(
      db.exec(
        "insert into legislative_terms(name,start_date,end_date) values(null,'2034-07-01','2037-06-30')",
      ),
    ).rejects.toMatchObject({ code: "23502" });
    await expect(
      db.query(
        "insert into legislative_terms(name,start_date,end_date) values($1,'2034-07-01','2037-06-30')",
        ["A".repeat(151)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await records("public.legislative_terms")).toEqual(before);
    expect(await records("public.committees")).toEqual(committees);
    await db.query(
      "insert into legislative_terms(name,start_date,end_date) values($1,'2034-07-01','2037-06-30')",
      ["A".repeat(150)],
    );
  });
});

test("clearing and renaming a term preserves committee identities and linked documents", async () => {
  const committees = await records("public.committees");
  const resolutions = await records("public.resolutions");
  const sessions = await records("public.sessions");
  await as("superadmin", async () => {
    await db.query("update legislative_terms set name='' where id=$1", [
      current,
    ]);
    expect(
      (
        await db.query(
          "select name,start_date::text,end_date::text from legislative_terms where id=$1",
          [current],
        )
      ).rows,
    ).toEqual([{ name: "", start_date: "2025-07-01", end_date: "2028-06-30" }]);
    await db.query(
      "update legislative_terms set name='Custom council term' where id=$1",
      [current],
    );
    await db.query("update legislative_terms set name='' where id=$1", [
      current,
    ]);
    await expect(
      db.query(
        "update legislative_terms set end_date='2026-12-16' where id=$1",
        [current],
      ),
    ).rejects.toThrow("exclude linked records");
    await expect(
      db.query(
        "update legislative_terms set start_date='2026-12-18' where id=$1",
        [current],
      ),
    ).rejects.toThrow("exclude linked records");
    await expect(
      db.query(
        "update legislative_terms set id=gen_random_uuid() where id=$1",
        [current],
      ),
    ).rejects.toThrow("Term IDs cannot change");
  });
  expect(await records("public.committees")).toEqual(committees);
  expect(await records("public.resolutions")).toEqual(resolutions);
  expect(await records("public.sessions")).toEqual(sessions);
});

test("only an active Superadmin may create or rename optional-name terms", async () => {
  const before = await records("public.legislative_terms");
  for (const user of ["legislative", "executive", "viewer", "anon"] as const)
    await as(user, async () => {
      await expect(
        db.exec(
          "insert into legislative_terms(start_date,end_date) values('2040-07-01','2043-06-30')",
        ),
      ).rejects.toMatchObject({ code: "42501" });
      const rename = () =>
        db.query(
          "update legislative_terms set name='Forged rename' where id=$1 returning id",
          [current],
        );
      if (user === "anon")
        await expect(rename()).rejects.toMatchObject({ code: "42501" });
      else expect((await rename()).rows).toEqual([]);
      await expect(
        db.query("delete from legislative_terms where id=$1", [current]),
      ).rejects.toMatchObject({ code: "42501" });
    });
  expect(await records("public.legislative_terms")).toEqual(before);
  await db.query("update staff_accounts set active=false where user_id=$1", [
    users.superadmin,
  ]);
  await as("superadmin", async () => {
    await expect(
      db.exec(
        "insert into legislative_terms(start_date,end_date) values('2040-07-01','2043-06-30')",
      ),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      (
        await db.query(
          "update legislative_terms set name='Revoked rename' where id=$1 returning id",
          [current],
        )
      ).rows,
    ).toEqual([]);
  });
  expect(await records("public.legislative_terms")).toEqual(before);
});
