import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const migrationPath =
  "supabase/migrations/202612280047_official_service_years.sql";
const rosterPath = "supabase/imports/20261228_council_roster_final.sql";
const fixture = JSON.parse(
  readFileSync("tests/fixtures/final-council-roster.json", "utf8"),
) as {
  office_id: string;
  terms: Record<string, unknown>[];
  officials: Record<string, unknown>[];
  committees: Record<string, unknown>[];
  documents: Record<string, unknown>[];
};
const manifest = JSON.parse(
  readFileSync(
    "supabase/imports/20261228_council_roster_final_manifest.json",
    "utf8",
  ),
) as {
  records: {
    source_cell: string;
    official_id: string;
    term_id: string;
  }[];
};
const staff = "00000000-0000-4000-8000-000000000047";
const byCell = (cell: string) => {
  const row = manifest.records.find((row) => row.source_cell === cell);
  if (!row) throw new Error(`Missing fixture cell ${cell}`);
  return row;
};
let db: PGlite;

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
async function insert(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await db.query(
    `insert into public.${table}(${columns.join(",")}) values(${columns.map((_, i) => `$${i + 1}`).join(",")})`,
    columns.map((column) => row[column]),
  );
}
async function snapshot() {
  const data: Record<string, unknown> = {};
  for (const { tablename } of (
    await db.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname='public' order by tablename",
    )
  ).rows)
    data[tablename] = (
      await db.query(
        `select to_jsonb(r) row from public.${tablename} r order by to_jsonb(r)::text`,
      )
    ).rows;
  return {
    data,
    triggers: (
      await db.query(
        "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
      )
    ).rows,
    policies: (
      await db.query(
        "select * from pg_policies order by schemaname,tablename,policyname",
      )
    ).rows,
    storage: (await db.query("select * from storage.objects")).rows,
  };
}
async function rejectsMigration(change: () => Promise<unknown>) {
  const before = await snapshot();
  await db.exec("begin");
  try {
    await change();
    await expect(
      db.exec(readFileSync(migrationPath, "utf8")),
    ).rejects.toThrow();
  } finally {
    await db.exec("rollback");
  }
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await db.query(
        "select 1 from information_schema.columns where table_schema='public' and table_name='officials' and column_name='service_years'",
      )
    ).rows,
  ).toHaveLength(0);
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
      (file) =>
        file.endsWith(".sql") &&
        file <= "202612280046_optional_document_sessions.sql",
    )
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
    "insert into auth.users values($1,'service-years@test.local')",
    [staff],
  );
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [staff],
  );
  const tables = [
    "officials",
    "legislative_terms",
    "committees",
    "ordinances",
    "resolutions",
    "sessions",
    "municipal_documents",
  ];
  for (const table of tables)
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
  const normalize = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const committee of fixture.committees) {
    const master = masters.find(
      (master) => normalize(master.name) === normalize(String(committee.name)),
    );
    if (!master) throw new Error(`Missing fixture master ${committee.name}`);
    await insert("committees", { ...committee, master_id: master.id });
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
  for (const table of tables)
    await db.exec(`alter table public.${table} enable trigger user`);
  await db.exec(readFileSync(rosterPath, "utf8"));
  await asStaff(async () => {
    const executiveOffice = (
      await db.query<{ id: string }>(
        "select id::text from departments where department='executive' and active and archived_at is null order by id limit 1",
      )
    ).rows[0].id;
    for (const row of [
      {
        id: "service-years-ascii",
        name: "Hon. ASCII Member (2004-2007)",
        office_id: fixture.office_id,
        content_scope: "legislative",
        branch: "legislative",
        legislative_role: "SANGGUNIANG_BAYAN",
        term_id: byCell("C54").term_id,
      },
      {
        id: "service-years-parentheses",
        name: "Hon. Member (Acting)",
        office_id: fixture.office_id,
        content_scope: "legislative",
        branch: "legislative",
        legislative_role: "SANGGUNIANG_BAYAN",
        term_id: byCell("C54").term_id,
      },
      {
        id: "service-years-executive",
        name: "Executive Member (1990–1991)",
        office_id: executiveOffice,
        content_scope: "executive",
        branch: "executive",
        legislative_role: null,
        term_id: null,
      },
    ])
      await insert("officials", {
        ...row,
        role: "Preserved role",
        description: "Preserved biography\nWith line breaks.",
        photo_url: "https://example.test/preserved-photo.webp",
        published: false,
        sort_order: 0,
      });
    for (const collection of ["ordinances", "resolutions"])
      await insert(collection, {
        id: `service-years-${collection}`,
        number: "service-years",
        title: "Preserved document with three member references",
        date_approved: "2012-03-05",
        year: 2012,
        author: "",
        status: "Approved",
        summary: "Unchanged document body",
        office_id: fixture.office_id,
        content_scope: "legislative",
        author_id: byCell("C69").official_id,
        co_author_id: byCell("C71").official_id,
        co_author_2_id: byCell("C72").official_id,
        published: false,
        sort_order: 0,
      });
  });
  await db.exec(
    "insert into storage.objects values('municipal-media','officials/preserved/profile.webp')",
  );
});

test.afterAll(async () => await db?.close());

test("rolls back owner, trigger and reversed-year conflicts without partial schema or content changes", async () => {
  await rejectsMigration(() =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [staff]),
  );
  await rejectsMigration(() =>
    db.exec("alter table officials disable trigger update_timestamp"),
  );
  await rejectsMigration(() =>
    asStaff(() =>
      db.query("update officials set name=$1 where id=$2", [
        "Hon. ASCII Member (2007–2004)",
        "service-years-ascii",
      ]),
    ),
  );
});

test("moves year suffixes into optional service_years while preserving every stored reference and timestamp", async () => {
  const before = await snapshot();
  const officialsBefore = (
    await db.query<{ id: string; row: Record<string, unknown> }>(
      "select id,to_jsonb(o) row from officials o order by id",
    )
  ).rows;
  const expectedMoved = officialsBefore.filter(
    ({ row }) =>
      row.content_scope === "legislative" &&
      / \(\d{4}(?:[-–]\d{4})?\)$/.test(String(row.name)),
  );
  expect(expectedMoved).toHaveLength(19);
  const result = await db.exec(readFileSync(migrationPath, "utf8"));
  expect(result.flatMap((item) => item.rows)).toContainEqual({
    verification: "CHECKS_PASSED",
    officials_with_service_years_moved: 19,
  });
  const after = await snapshot();
  const withoutRepresentationalFields = (row: Record<string, unknown>) => {
    const { name: _name, service_years: _years, ...preserved } = row;
    void _name;
    void _years;
    return preserved;
  };
  for (const prior of officialsBefore) {
    const saved = (
      await db.query<{ row: Record<string, unknown> }>(
        "select to_jsonb(o) row from officials o where id=$1",
        [prior.id],
      )
    ).rows[0].row;
    expect(withoutRepresentationalFields(saved)).toEqual(
      withoutRepresentationalFields(prior.row),
    );
    const suffix =
      prior.row.content_scope === "legislative"
        ? /^(.*) \((\d{4})(?:[-–](\d{4}))?\)$/.exec(String(prior.row.name))
        : null;
    expect(saved.name).toBe(suffix ? suffix[1] : prior.row.name);
    expect(saved.service_years).toBe(
      suffix ? suffix[2] + (suffix[3] ? `–${suffix[3]}` : "") : "",
    );
  }
  const {
    officials: _oldOfficials,
    audit_logs: oldAudits,
    ...oldData
  } = before.data;
  const {
    officials: _newOfficials,
    audit_logs: newAudits,
    ...newData
  } = after.data;
  void _oldOfficials;
  void _newOfficials;
  expect(newData).toEqual(oldData);
  expect(
    (newAudits as unknown[]).length - (oldAudits as unknown[]).length,
  ).toBe(19);
  expect(after.triggers).toEqual(before.triggers);
  expect(after.policies).toEqual(before.policies);
  expect(after.storage).toEqual(before.storage);
  expect(
    (
      await db.query("select name,service_years from officials where id=$1", [
        byCell("C72").official_id,
      ])
    ).rows,
  ).toEqual([{ name: "Hon. Mark Joseph P. Gerongco", service_years: "2012" }]);
});

test("keeps ordinance and resolution author and both co-author IDs while resolving clean names", async () => {
  for (const collection of ["ordinances", "resolutions"]) {
    const row = (
      await db.query(
        `select d.author_id,d.co_author_id,d.co_author_2_id,a.name author_name,c.name co_author_name,c2.name co_author_2_name
         from ${collection} d join officials a on a.id=d.author_id
         join officials c on c.id=d.co_author_id join officials c2 on c2.id=d.co_author_2_id where d.id=$1`,
        [`service-years-${collection}`],
      )
    ).rows[0];
    expect(row).toEqual({
      author_id: byCell("C69").official_id,
      co_author_id: byCell("C71").official_id,
      co_author_2_id: byCell("C72").official_id,
      author_name: "Hon. Dennis B. Bareja",
      co_author_name: "Hon. Jephthah P. Yapha",
      co_author_2_name: "Hon. Mark Joseph P. Gerongco",
    });
  }
});

test("accepts blank, a single year and ascending canonical ranges while rejecting invalid values", async () => {
  for (const value of ["", "2012", "2004–2007", "2004–2004"])
    await asStaff(async () => {
      await db.query("update officials set service_years=$1 where id=$2", [
        value,
        "service-years-ascii",
      ]);
      expect(
        (
          await db.query("select service_years from officials where id=$1", [
            "service-years-ascii",
          ])
        ).rows,
      ).toEqual([{ service_years: value }]);
    });
  for (const value of [
    null,
    "201",
    "2012-2013",
    "2012–2011",
    "2012–2013–2014",
    " 2012",
    "2012 ",
    "unknown",
  ])
    await expect(
      asStaff(() =>
        db.query("update officials set service_years=$1 where id=$2", [
          value,
          "service-years-ascii",
        ]),
      ),
    ).rejects.toThrow(/service_years|not-null|check constraint/i);
  await asStaff(async () => {
    await insert("officials", {
      id: "service-years-optional-default",
      name: "Hon. Optional Field Member",
      role: "Sangguniang Bayan",
      branch: "legislative",
      description: "",
      office_id: fixture.office_id,
      content_scope: "legislative",
      legislative_role: "SANGGUNIANG_BAYAN",
      term_id: byCell("C54").term_id,
      published: false,
      sort_order: 0,
    });
    expect(
      (
        await db.query("select service_years from officials where id=$1", [
          "service-years-optional-default",
        ])
      ).rows,
    ).toEqual([{ service_years: "" }]);
  });
});

test("refuses the superseded roster import after migration 047 before reintroducing name suffixes", async () => {
  const before = await snapshot();
  await expect(db.exec(readFileSync(rosterPath, "utf8"))).rejects.toThrow(
    /047|service.year|supersed/i,
  );
  await db.exec("rollback");
  expect(await snapshot()).toEqual(before);
});
