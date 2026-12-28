import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const importPath = "supabase/imports/20261228_council_roster_final.sql";
const manifestPath =
  "supabase/imports/20261228_council_roster_final_manifest.json";
const fixture = JSON.parse(
  readFileSync("tests/fixtures/final-council-roster.json", "utf8"),
) as {
  office_id: string;
  source_sha256: string;
  terms: Record<string, unknown>[];
  officials: Record<string, unknown>[];
  committees: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  expected_roster: {
    source_cell: string;
    term_id: string;
    name: string;
    legislative_role: string;
    existing_id: string | null;
    service_period: string | null;
    role: string;
  }[];
  retired_id: string;
  outside_source_scope: string[];
};
type ManifestRecord = {
  official_id: string;
  source_cell: string;
  term_id: string;
  name: string;
  legislative_role: string;
  position_description: string;
  existing: boolean;
};
type JsonRow = { id: string; row: Record<string, unknown> };
const staff = "00000000-0000-4000-8000-000000000001";
const lastMigration = "202612280046_optional_document_sessions.sql";
let db: PGlite;
let initialOfficials: JsonRow[];
let initialState: Record<string, unknown>;
let manifest: {
  office_id: string;
  source_sha256: string;
  records: ManifestRecord[];
  retire: { official_id: string; replacement_official_id: string }[];
};

function sql() {
  return readFileSync(importPath, "utf8");
}
async function asStaff<T>(run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    staff,
  ]);
  await db.exec("set role authenticated");
  try {
    return await run();
  } finally {
    await db.exec(
      "reset role;select set_config('request.jwt.claim.sub','',false)",
    );
  }
}
async function rows(table: string): Promise<JsonRow[]> {
  return (
    await db.query<JsonRow>(
      `select id::text id,to_jsonb(r) row from public.${table} r order by id`,
    )
  ).rows;
}
async function snapshot() {
  const result: Record<string, unknown> = {};
  for (const table of [
    "officials",
    "legislative_terms",
    "committee_master",
    "committees",
    "ordinances",
    "resolutions",
    "sessions",
    "municipal_documents",
    "departments",
    "audit_logs",
    "staff_accounts",
    "user_office_access",
  ])
    result[table] = (
      await db.query(
        `select to_jsonb(r) row from public.${table} r order by to_jsonb(r)::text`,
      )
    ).rows;
  result.triggers = (
    await db.query(
      `select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition
       from pg_trigger where not tgisinternal order by relation,tgname`,
    )
  ).rows;
  result.policies = (
    await db.query(
      "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
    )
  ).rows;
  result.functions = (
    await db.query(
      `select p.oid::regprocedure::text identity,pg_get_functiondef(p.oid) definition
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.prorettype='trigger'::regtype
       order by identity`,
    )
  ).rows;
  result.storage = (await db.query("select * from storage.objects")).rows;
  return result;
}
async function insert(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await db.query(
    `insert into public.${table}(${columns.join(",")}) values(${columns.map((_, i) => `$${i + 1}`).join(",")})`,
    columns.map((column) => row[column]),
  );
}
async function rejectsAtomically(
  change: () => Promise<unknown>,
  error?: RegExp,
) {
  const before = await snapshot();
  await db.exec("begin");
  try {
    await change();
    await expect(db.exec(sql())).rejects.toThrow(error);
  } finally {
    await db.exec("rollback");
  }
  expect(await snapshot()).toEqual(before);
}

test.beforeAll(async () => {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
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
    .filter((file) => file.endsWith(".sql") && file <= lastMigration)
    .sort()) {
    if (file === "202609300002_media.sql") continue;
    if (file === "202610010007_single_legislative_access.sql")
      await db.exec(
        `alter table offices alter column id set default '${fixture.office_id}'::uuid`,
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
    "insert into auth.users values($1,'council-roster@test.local')",
    [staff],
  );
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [staff],
  );
  // Only fixture installation suspends user triggers. The import itself runs
  // with every production guard restored, using the actual hosted content IDs.
  const contentTables = [
    "officials",
    "legislative_terms",
    "committees",
    "ordinances",
    "resolutions",
    "sessions",
    "municipal_documents",
  ];
  for (const table of contentTables)
    await db.exec(`alter table public.${table} disable trigger user`);
  for (const table of [
    "ordinances",
    "resolutions",
    "municipal_documents",
    "sessions",
    "committees",
  ])
    await db.exec(`delete from public.${table}`);
  await db.exec("delete from officials where content_scope='legislative'");
  for (const term of fixture.terms) await insert("legislative_terms", term);
  for (const official of fixture.officials) await insert("officials", official);
  const masters = (
    await db.query<{ id: string; name: string }>(
      "select id::text,name from committee_master",
    )
  ).rows;
  const normalized = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const committee of fixture.committees) {
    const master = masters.find(
      (master) =>
        normalized(master.name) === normalized(String(committee.name)),
    );
    expect(master, String(committee.name)).toBeDefined();
    await insert("committees", { ...committee, master_id: master!.id });
  }
  for (const collection of ["ordinances", "resolutions"]) {
    let position = 0;
    for (const document of fixture.documents.filter(
      (row) => row.collection === collection,
    )) {
      const { collection: _collection, ...reference } = document;
      void _collection;
      await insert(collection, {
        ...reference,
        title: `Preserved ${collection} ${document.id}`,
        date_approved: `${document.year}-07-13`,
        author: "",
        status: "Approved",
        summary: "Preserved document body\nWith original line breaks.",
        pdf_url: `https://example.test/attachments/${document.id}.pdf`,
        archive_path: `${collection === "ordinances" ? "Ordinance" : "Resolution"}/${document.year}/${document.id}.pdf`,
        approval_mode: "authored",
        sort_order: document.published ? ++position : 0,
      });
    }
  }
  // These fields must survive even on name-corrected historical officials.
  await db.query(
    "update officials set description='Preserved custom historical biography.',photo_url='https://example.test/history.webp' where id=$1",
    ["6318a60a-a01d-4fc3-ad23-d7ea2a1ff7bb"],
  );
  await db.exec(
    "insert into storage.objects values('municipal-media','officials/preserved/profile.webp')",
  );
  for (const table of contentTables)
    await db.exec(`alter table public.${table} enable trigger user`);
  initialOfficials = await rows("officials");
  initialState = await snapshot();
});

test.afterAll(async () => await db?.close());

test("pins the final workbook identities and preserves both approved 2001–2004 spellings", () => {
  expect(manifest.office_id).toBe(fixture.office_id);
  expect(manifest.source_sha256).toBe(fixture.source_sha256);
  expect(manifest.records).toHaveLength(159);
  for (const expected of fixture.expected_roster) {
    const row = manifest.records.find(
      (row) => row.source_cell === expected.source_cell,
    );
    expect(row).toMatchObject({
      term_id: expected.term_id,
      name: expected.name,
      legislative_role: expected.legislative_role,
    });
    if (expected.existing_id)
      expect(row).toMatchObject({
        official_id: expected.existing_id,
        existing: true,
      });
    else expect(row?.existing).toBe(false);
  }
  expect(manifest.records.filter((row) => !row.existing)).toHaveLength(10);
  expect(new Set(manifest.records.map((row) => row.official_id)).size).toBe(
    159,
  );
});

test("refuses staff JWTs, changed term dates, identity drift and disabled guards without partial writes", async () => {
  await rejectsAtomically(
    () =>
      db.query("select set_config('request.jwt.claim.sub',$1,false)", [staff]),
    /owner|JWT/i,
  );
  await rejectsAtomically(() => db.exec("set role service_role"), /owner|JWT/i);
  await rejectsAtomically(() =>
    db.query(
      "update legislative_terms set start_date='1986-07-02' where id=$1",
      ["1b975a74-a1a5-44f7-bfa4-77702ee1b8c2"],
    ),
  );
  await rejectsAtomically(() =>
    asStaff(() =>
      db.query(
        "update officials set name='Unexpected identity drift' where id='1'",
      ),
    ),
  );
  await rejectsAtomically(() =>
    db.exec(
      "alter table officials disable trigger protect_legislative_reference",
    ),
  );
});

test("refuses duplicate identities or a newly referenced obsolete official and preserves every existing row", async () => {
  await rejectsAtomically(async () => {
    const original = fixture.officials.find((row) => row.id === "1")!;
    await db.exec("alter table officials disable trigger z_reorder");
    await insert("officials", {
      ...original,
      id: "duplicate-current-alpas",
      published: false,
      sort_order: 0,
    });
    await db.exec(
      "set constraints all immediate;alter table officials enable trigger z_reorder",
    );
  });
  await rejectsAtomically(async () => {
    const retired = fixture.officials.find(
      (row) => row.id === fixture.retired_id,
    )!;
    await db.exec("alter table ordinances disable trigger z_reorder");
    await insert("ordinances", {
      id: "new-taping-reference",
      number: "999",
      title: "Newly linked historical ordinance",
      date_approved: "1999-07-05",
      year: 1999,
      author: "",
      status: "Approved",
      summary: "Preserve this newly linked historical identity.",
      author_id: retired.id,
      approval_mode: "authored",
      office_id: fixture.office_id,
      content_scope: "legislative",
      term_id: retired.term_id,
      published: false,
      sort_order: 0,
    });
    await db.exec(
      "set constraints all immediate;alter table ordinances enable trigger z_reorder",
    );
  }, /referenc|linked/i);
});

test("a failure after several official updates rolls back names, retirements, inserts, audits and trigger state", async () => {
  await rejectsAtomically(async () => {
    const definition = (
      await db.query<{ definition: string }>(
        "select pg_get_functiondef('public.portal_touch_updated_at()'::regprocedure) definition",
      )
    ).rows[0].definition;
    await db.exec(
      definition.replace(
        /\bbegin\b/i,
        `begin
         if TG_TABLE_NAME='officials' then
          perform set_config('test.council_update_count',
           (coalesce(nullif(current_setting('test.council_update_count',true),''),'0')::integer+1)::text,true);
          if current_setting('test.council_update_count',true)::integer=3 then
           raise exception 'Injected failure after earlier roster updates';
          end if;
         end if;`,
      ),
    );
  }, /Injected failure after earlier roster updates/);
});

test("reconciles the final roster using stable IDs while preserving linked records, photos, biographies and the 1982 term", async () => {
  const result = await db.exec(sql());
  expect(
    result
      .flatMap((part) => part.rows)
      .find((row) => row.verification === "CHECKS_PASSED"),
  ).toEqual({
    verification: "CHECKS_PASSED",
    final_roster_records: 159,
    inserted_officials: 10,
    updated_officials: 32,
    reused_unchanged: 117,
    retired_without_deletion: 1,
  });
  const officials = await rows("officials");
  expect(officials.length).toBe(initialOfficials.length + 10);
  const expectedNames = new Set(["name", "description", "updated_at"]);
  for (const target of manifest.records) {
    const saved = officials.find((row) => row.id === target.official_id)!;
    expect(saved.row).toMatchObject({
      name: target.name,
      term_id: target.term_id,
      legislative_role: target.legislative_role,
      office_id: fixture.office_id,
      published: true,
    });
    if (target.position_description)
      expect(saved.row.description).toContain(target.position_description);
    if (target.existing) {
      const before = initialOfficials.find(
        (row) => row.id === target.official_id,
      )!;
      for (const [column, value] of Object.entries(before.row))
        if (!expectedNames.has(column))
          expect(saved.row[column], column).toEqual(value);
      if (before.row.description)
        expect(saved.row.description).toContain(String(before.row.description));
      if (!target.position_description)
        expect(saved.row.description).toEqual(before.row.description);
    } else {
      expect(saved.row.photo_url).toBeNull();
      expect(saved.row.is_sample).toBe(false);
    }
  }
  const retired = officials.find((row) => row.id === fixture.retired_id)!;
  const oldRetired = initialOfficials.find(
    (row) => row.id === fixture.retired_id,
  )!;
  expect(retired.row).toMatchObject({
    name: oldRetired.row.name,
    term_id: oldRetired.row.term_id,
    published: false,
    sort_order: 0,
  });
  for (const [column, value] of Object.entries(oldRetired.row))
    if (!["published", "sort_order", "updated_at"].includes(column))
      expect(retired.row[column]).toEqual(value);
  for (const id of fixture.outside_source_scope)
    expect(officials.find((row) => row.id === id)).toEqual(
      initialOfficials.find((row) => row.id === id),
    );
  const replacement = manifest.retire.find(
    (row) => row.official_id === fixture.retired_id,
  )!;
  expect(replacement.replacement_official_id).not.toBe(fixture.retired_id);
  expect(
    officials.find((row) => row.id === replacement.replacement_official_id)?.row
      .sort_order,
  ).toBe(oldRetired.row.sort_order);
  const after = await snapshot();
  for (const key of Object.keys(initialState))
    if (!["officials", "audit_logs"].includes(key))
      expect(after[key], key).toEqual(initialState[key]);
});

test("a second complete run preserves every ID, timestamp, publication position, reference and audit event", async () => {
  const before = await snapshot();
  await db.exec(sql());
  expect(await snapshot()).toEqual(before);
});
