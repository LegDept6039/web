import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const sqlPath = "supabase/imports/20261228_sessions_2025_jul_dec.sql";
const manifest = JSON.parse(
  readFileSync(
    "supabase/imports/20261228_sessions_2025_jul_dec_manifest.json",
    "utf8",
  ),
);
const office = manifest.office_id as string;
const term = manifest.term_id as string;
const user = "00000000-0000-4000-8000-000000000001";
const existing = "982765fc-7b11-465e-8565-4739d98fdd32";
let db: PGlite;

async function asStaff<T>(run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  try {
    return await run();
  } finally {
    await db.exec(
      "reset role;select set_config('request.jwt.claim.sub','',false)",
    );
  }
}
async function snapshot() {
  const state: Record<string, unknown> = {};
  for (const table of [
    "sessions",
    "ordinances",
    "resolutions",
    "municipal_documents",
    "departments",
    "legislative_terms",
    "audit_logs",
  ])
    state[table] = (
      await db.query(
        `select to_jsonb(r) row from public.${table} r order by to_jsonb(r)::text`,
      )
    ).rows;
  state.triggers = (
    await db.query(
      "select tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where tgrelid='public.sessions'::regclass order by tgname",
    )
  ).rows;
  return state;
}
async function rejectsWithoutChanges(
  change: () => Promise<unknown>,
  error: RegExp,
) {
  const before = await snapshot();
  await db.exec("begin");
  try {
    await change();
    await expect(db.exec(readFileSync(sqlPath, "utf8"))).rejects.toThrow(error);
  } finally {
    await db.exec("rollback");
  }
  expect(await snapshot()).toEqual(before);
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
    .filter(
      (f) =>
        f.endsWith(".sql") &&
        f <= "202612170044_optional_legislative_term_name.sql",
    )
    .sort()) {
    if (file === "202609300002_media.sql") continue;
    if (file === "202610010007_single_legislative_access.sql")
      await db.exec(
        `alter table offices alter column id set default '${office}'::uuid`,
      );
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    if (file === "202610010007_single_legislative_access.sql")
      await db.exec(
        "alter table offices alter column id set default gen_random_uuid()",
      );
    if (file === "202610010005_legislative_modules.sql")
      await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  }
  await db.query(
    "insert into auth.users values($1,'session-import@test.local')",
    [user],
  );
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [user],
  );
  await asStaff(async () => {
    await db.query(
      "insert into legislative_terms(id,name,start_date,end_date) values($1,'17th','2025-07-01','2028-06-30')",
      [term],
    );
    for (const [id, name, number, date] of [
      [existing, "6th REGULAR SESSION", "6", "2025-08-04"],
      [
        "4d289c7c-3667-4ccc-accb-36c9899cab9a",
        "25th Regular Session",
        "25",
        "2026-01-12",
      ],
    ])
      await db.query(
        `insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,sort_order)
      values($1,$2,$3,$4,'Regular session','Preserved session description',array['Preserved agenda'],
      '/images/department-placeholder.svg',$5,'legislative',
      (select coalesce(max(sort_order),0)+1 from sessions where office_id=$5 and content_scope='legislative' and published))`,
        [id, name, number, date, office],
      );
    await db.query(
      `insert into resolutions(id,number,title,date_approved,year,author,status,summary,office_id,content_scope,approval_mode,session_id)
      values('preserved-session-resolution','099','Preserved linked resolution','2025-08-04',2025,'','Approved','Preserved body',$1,'legislative','mass_motion',$2)`,
      [office, existing],
    );
  });
});
test.afterAll(async () => await db.close());

test("conflicting saved date, number, title or ambiguous match rolls back every change", async () => {
  await rejectsWithoutChanges(
    () =>
      asStaff(() =>
        db.query(
          `insert into sessions(id,name,number,date,type,description,image,office_id,content_scope,sort_order)
      values('ambiguous-extra','6th Regular Session','6','2025-08-04','Regular session','','/images/department-placeholder.svg',$1,'legislative',
      (select coalesce(max(sort_order),0)+1 from sessions where office_id=$1 and content_scope='legislative' and published))`,
          [office],
        ),
      ),
    /matches multiple saved sessions/,
  );
  await rejectsWithoutChanges(
    () =>
      asStaff(() =>
        db.query("update sessions set name='Conflicting session' where id=$1", [
          existing,
        ]),
      ),
    /conflicts with an existing session/,
  );
  await rejectsWithoutChanges(
    () =>
      asStaff(() =>
        db.query("update sessions set number='99' where id=$1", [existing]),
      ),
    /conflicts with an existing session/,
  );
  await rejectsWithoutChanges(
    () =>
      asStaff(() =>
        db.query(
          `insert into sessions(id,name,number,date,type,description,image,office_id,content_scope,sort_order)
    values('conflicting-extra','Extra session','1','2025-07-02','Regular session','','/images/department-placeholder.svg',$1,'legislative',
    (select coalesce(max(sort_order),0)+1 from sessions where office_id=$1 and content_scope='legislative' and published))`,
          [office],
        ),
      ),
    /conflicts with an existing session/,
  );
});

test("unexpected trigger changes and staff JWTs refuse the import without changing records", async () => {
  await rejectsWithoutChanges(
    () =>
      db.exec(
        "alter table sessions disable trigger protect_document_session_authors",
      ),
    /Unexpected session trigger state/,
  );
  await rejectsWithoutChanges(
    () =>
      db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]),
    /database owner without a staff JWT/,
  );
});

test("imports exactly 24 new published sessions, preserves all existing data and excludes other dates", async () => {
  const before = await snapshot();
  const result = await db.exec(readFileSync(sqlPath, "utf8"));
  const summary = result
    .flatMap((r) => r.rows)
    .find((r) => r.verification === "CHECKS_PASSED");
  expect(summary).toEqual({
    verification: "CHECKS_PASSED",
    source_sessions: 25,
    inserted_sessions: 24,
    reused_unchanged: 1,
  });
  const report = result
    .flatMap((r) => r.rows)
    .filter((r) => typeof r.source_row === "number");
  expect(report).toHaveLength(25);
  expect(report[0]).toMatchObject({
    source_row: 33,
    name: "2nd Special Session",
    date: "December 26, 2025",
  });
  expect(report[24]).toMatchObject({
    source_row: 6,
    name: "1st Inaugural Session",
    date: "July 1, 2025",
  });
  const after = await snapshot();
  for (const table of [
    "ordinances",
    "resolutions",
    "municipal_documents",
    "departments",
    "legislative_terms",
    "triggers",
  ])
    expect(after[table]).toEqual(before[table]);
  const sessions = (after.sessions as { row: { id: string } }[]).map(
    (r) => r.row,
  );
  for (const preserved of before.sessions as { row: { id: string } }[])
    expect(sessions.find((s) => s.id === preserved.row.id)).toEqual(
      preserved.row,
    );
  const imported = (
    await db.query<{
      name: string;
      number: string;
      date: string;
      type: string;
    }>(
      "select name,number,date::text,type from sessions where date between '2025-07-01' and '2025-12-31' order by date",
    )
  ).rows;
  expect(imported).toHaveLength(25);
  expect(imported.find((s) => s.date === "2025-07-01")).toEqual({
    name: "1st Inaugural Session",
    number: "1",
    date: "2025-07-01",
    type: "Regular session",
  });
  expect(imported.find((s) => s.date === "2025-07-07")).toMatchObject({
    name: "2nd Regular Session",
    number: "2",
  });
  for (const row of manifest.rows) {
    expect(imported.find((s) => s.date === row.date)).toEqual({
      name: row.existing_name || row.name,
      number: row.number,
      date: row.date,
      type: row.type,
    });
  }
  expect(
    imported.filter((s) => s.type === "Special session").map((s) => s.name),
  ).toEqual(["1st Special Session", "2nd Special Session"]);
  expect(imported.some((s) => s.name === "21st Regular Session")).toBe(true);
  expect(imported.some((s) => s.name === "22nd Regular Session")).toBe(true);
  expect(imported.some((s) => s.name === "23rd Regular Session")).toBe(true);
  for (const excluded of manifest.excluded_dates)
    expect(imported.some((s) => s.date === excluded.date)).toBe(false);
});

test("an exact rerun adds no sessions or audit entries and leaves every row and trigger unchanged", async () => {
  const before = await snapshot();
  const result = await db.exec(readFileSync(sqlPath, "utf8"));
  expect(
    result
      .flatMap((r) => r.rows)
      .find((r) => r.verification === "CHECKS_PASSED"),
  ).toEqual({
    verification: "CHECKS_PASSED",
    source_sessions: 25,
    inserted_sessions: 0,
    reused_unchanged: 25,
  });
  expect(await snapshot()).toEqual(before);
});
