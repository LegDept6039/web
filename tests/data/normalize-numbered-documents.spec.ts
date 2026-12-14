import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

const maintenance = readFileSync(
  "supabase/maintenance/20261210_normalize_numbered_document_numbers.sql",
  "utf8",
);
const apply = maintenance.replace(/ROLLBACK;\s*$/, "COMMIT;");
const migration042 = "202612100042_automatic_numbered_archive_lookup.sql";
const admin = "00000000-0000-4000-8000-000000000001";
const term = "10000000-0000-4000-8000-000000000043";
const tables = ["ordinances", "resolutions"] as const;
type Collection = (typeof tables)[number];
const padding = [
  { id: "coastal-protection", year: 2025, old: "12-2025", next: "012" },
  { id: "water-safety", year: 2026, old: "01-2026", next: "001" },
  { id: "solid-waste", year: 2026, old: "02-2026", next: "002" },
  { id: "local-enterprise", year: 2026, old: "03-2026", next: "003" },
];
let db: PGlite;
let legislativeOffice: string;
let executiveOffice: string;

test.describe.configure({ mode: "serial" });

async function openDatabase(include042 = true) {
  db = new PGlite();
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create schema auth;grant usage on schema auth to anon,authenticated;
    create table auth.users(id uuid primary key,email text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create schema storage;grant usage on schema storage to anon,authenticated;
    create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;
    grant select,insert,delete on storage.objects to authenticated;grant select on storage.objects to anon;
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create policy public_media_read on storage.objects for select to anon,authenticated using(bucket_id='municipal-media');
  `);
  for (const file of readdirSync("supabase/migrations")
    .filter(
      (file) =>
        file.endsWith(".sql") &&
        file <= migration042 &&
        (include042 || file !== migration042),
    )
    .sort()) {
    if (file === "202609300002_media.sql") continue;
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    if (file === "202610010005_legislative_modules.sql")
      await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  }
  await db.exec("truncate public.ordinances,public.resolutions");
  legislativeOffice = (
    await db.query<{ id: string }>(
      "select id from public.departments where department='legislative' and active and archived_at is null limit 1",
    )
  ).rows[0].id;
  executiveOffice = (
    await db.query<{ id: string }>(
      "select id from public.departments where department='executive' and active and archived_at is null and parent_department_id is null limit 1",
    )
  ).rows[0].id;
  await db.query("insert into auth.users values($1,'maintenance@test.local')", [
    admin,
  ]);
  await db.query(
    "update public.staff_accounts set role='superadmin',active=true where user_id=$1",
    [admin],
  );
  await db.query(
    "insert into public.legislative_terms(id,name,start_date,end_date) values($1,'Preserved term','2025-07-01','2028-06-30')",
    [term],
  );
  // Legacy fixtures deliberately have no matching sessions/terms. Ordinary
  // UPDATE would reject them or silently adopt newer authoring relationships.
  for (const table of tables) {
    await add(
      table,
      `${table}-legacy`,
      table === "resolutions" ? "001-2026" : "101-2026",
      {
        archivePath: `${table === "resolutions" ? "Resolution" : "Ordinance"}/2026/Retained custom.PDF`,
      },
    );
    await add(table, `${table}-draft`, "004-2025", {
      year: 2025,
      published: false,
    });
    await add(table, `${table}-clean`, "222");
    await add(table, `${table}-executive`, "003-2026", {
      scope: "executive",
    });
  }
  for (const row of padding)
    await add("ordinances", row.id, row.old, { year: row.year });
}

async function add(
  table: Collection,
  id: string,
  number: string,
  options: {
    year?: number;
    published?: boolean;
    scope?: "legislative" | "executive";
    archivePath?: string | null;
    linked?: boolean;
  } = {},
) {
  const year = options.year ?? 2026;
  const scope = options.scope ?? "legislative";
  const published = options.published ?? true;
  const office = scope === "legislative" ? legislativeOffice : executiveOffice;
  const position = (
    await db.query<{ position: number }>(
      `select coalesce(max(sort_order),0)+1 position from public.${table} where office_id=$1 and content_scope=$2 and published`,
      [office, scope],
    )
  ).rows[0].position;
  await db.exec(`alter table public.${table} disable trigger user`);
  await db.query(
    `insert into public.${table}(id,number,title,date_approved,year,author,status,summary,pdf_url,
      approval_mode,office_id,content_scope,published,sort_order,archive_path,created_by,
      created_at,updated_at,term_id,session_id,author_id)
     values($1,$2,'Original title',$3,$4,'Historical author','Approved','Original description',
      'https://legacy.example.test/retained.pdf','authored',$5,$6,$7,$8,$9,$10,
      '2026-10-01T01:02:03Z','2026-10-02T04:05:06Z',$11,$12,$13)`,
    [
      id,
      number,
      `${year}-11-09`,
      year,
      office,
      scope,
      published,
      published ? position : 0,
      options.archivePath ?? null,
      admin,
      options.linked ? term : null,
      options.linked ? "cleanup-session" : null,
      options.linked ? "cleanup-author" : null,
    ],
  );
  await db.exec(`alter table public.${table} enable trigger user`);
}

async function snapshot() {
  const output: Record<string, unknown> = {};
  for (const table of [
    ...tables,
    "municipal_documents",
    "departments",
    "officials",
    "committees",
    "sessions",
    "legislative_terms",
    "staff_accounts",
    "user_office_access",
    "audit_logs",
    "storage.objects",
  ])
    output[table] = (
      await db.query(
        `select to_jsonb(r) row from ${table} r order by to_jsonb(r)::text`,
      )
    ).rows;
  output.triggers = (
    await db.query(
      "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
    )
  ).rows;
  output.policies = (
    await db.query(
      "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
    )
  ).rows;
  return output;
}

async function rejectsWithoutChanges(pattern: RegExp) {
  const before = await snapshot();
  await expect(db.exec(apply)).rejects.toThrow(pattern);
  await db.exec("rollback");
  expect(await snapshot()).toEqual(before);
}

test.afterEach(async () => await db?.close());

test("default preview verifies real repair then rolls back all content and audit changes", async () => {
  await openDatabase();
  const before = await snapshot();
  const results = await db.exec(maintenance);
  expect(await snapshot()).toEqual(before);
  const mapping = results
    .flatMap((result) => result.rows)
    .filter((row) => Object.hasOwn(row, "old_number"));
  expect(mapping).toHaveLength(8);
  expect(mapping).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        collection: "resolutions",
        old_number: "001-2026",
        new_number: "001",
        affected_total: 8,
      }),
      expect.objectContaining({
        collection: "ordinances",
        old_number: "004-2025",
        new_number: "004",
      }),
    ]),
  );
  const summary = results
    .flatMap((result) => result.rows)
    .filter((row) => Object.hasOwn(row, "affected"));
  expect(summary).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ collection: "ALL", affected: 8 }),
    ]),
  );
});

test("apply preserves every field, existing relationships, timestamps, triggers and NAS identities", async () => {
  await openDatabase();
  await db.exec(`
    alter table public.officials disable trigger user;
    insert into public.officials(id,name,role,branch,description,legislative_role,office_id,content_scope,term_id,published,sort_order)
    values('cleanup-author','Preserved author','Councilor','legislative','Original author','SANGGUNIANG_BAYAN','${legislativeOffice}','legislative','${term}',false,0);
    alter table public.officials enable trigger user;
    alter table public.sessions disable trigger user;
    insert into public.sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,term_id,published,sort_order)
    values('cleanup-session','Preserved session','99','2026-11-09','Regular session','Original session',array[]::text[],'/images/department-placeholder.svg','${legislativeOffice}','legislative','${term}',true,
     (select coalesce(max(sort_order),0)+1 from public.sessions where office_id='${legislativeOffice}' and content_scope='legislative'));
    alter table public.sessions enable trigger user;
  `);
  await add("resolutions", "linked-resolution", "0003-2026", { linked: true });
  await add("ordinances", "two-digit-ordinance", "01-2026");
  for (const table of tables)
    for (const [index, number] of [
      "005-2025",
      " 006-2026",
      "AB007-2026",
      "008-2026-2026",
      "Resolution No. 009-2026",
      "010-2026\n",
    ].entries())
      await add(table, `${table}-excluded-${index}`, number);
  const before = await snapshot();
  const paths = (
    await db.query(
      "select id,public.portal_numbered_archive_path('resolutions',year,number) path from public.resolutions order by id",
    )
  ).rows;
  await db.exec(apply);
  const after = await snapshot();
  for (const table of tables) {
    const rows = before[table] as { row: Record<string, unknown> }[];
    const expected = rows.map(({ row }) => ({
      row: {
        ...row,
        number:
          row.content_scope === "legislative" &&
          /^[0-9]+-[1-9][0-9]{3}$/.test(String(row.number)) &&
          String(row.number).endsWith(`-${row.year}`)
            ? table === "ordinances" && padding.some((p) => p.id === row.id)
              ? padding.find((p) => p.id === row.id)!.next
              : String(row.number).slice(0, -5)
            : row.number,
      },
    }));
    expect(after[table]).toEqual(expected);
  }
  expect(
    (
      await db.query(
        "select id,public.portal_numbered_archive_path('resolutions',year,number) path from public.resolutions order by id",
      )
    ).rows,
  ).toEqual(paths);
  for (const [key, value] of Object.entries(before))
    if (![...tables, "audit_logs"].includes(key))
      expect(after[key]).toEqual(value);
  const auditBefore = before.audit_logs as { row: Record<string, unknown> }[];
  const auditAfter = after.audit_logs as { row: Record<string, unknown> }[];
  const priorAuditId = Math.max(
    0,
    ...auditBefore.map(({ row }) => Number(row.id)),
  );
  expect(auditAfter).toHaveLength(auditBefore.length + 10);
  expect(
    auditAfter.filter(
      ({ row }) =>
        Number(row.id) > priorAuditId &&
        row.action === "update" &&
        (String(row.entity_id).endsWith("-legacy") ||
          String(row.entity_id).endsWith("-draft") ||
          row.entity_id === "linked-resolution" ||
          row.entity_id === "two-digit-ordinance" ||
          padding.some((p) => p.id === row.entity_id)),
    ),
  ).toHaveLength(10);
  const once = await snapshot();
  const second = await db.exec(apply);
  expect(await snapshot()).toEqual(once);
  expect(second.flatMap((result) => result.rows)).toContainEqual({
    verification: "CHECKS_PASSED",
    collection: "ALL",
    year: null,
    affected: 0,
  });
});

test("repair is compatible before migration 042 is installed", async () => {
  await openDatabase(false);
  expect(
    (
      await db.query<{ helper: string | null }>(
        "select to_regprocedure('public.portal_numbered_archive_path(text,integer,text)') helper",
      )
    ).rows[0].helper,
  ).toBeNull();
  await db.exec(apply);
  expect(
    (
      await db.query(
        "select number,archive_path from public.resolutions where id='resolutions-legacy'",
      )
    ).rows[0],
  ).toEqual({
    number: "001",
    archive_path: "Resolution/2026/Retained custom.PDF",
  });
});

test("only the four reviewed IDs receive padding and their new automatic NAS names authorize", async () => {
  await openDatabase();
  const originalPaths = new Map<string, string>();
  for (const row of padding)
    originalPaths.set(
      row.id,
      (
        await db.query<{ path: string }>(
          "select public.portal_numbered_archive_path('ordinances',$1,$2) path",
          [row.year, row.old],
        )
      ).rows[0].path,
    );
  await db.exec(apply);
  for (const row of padding) {
    const path = `Ordinance/${row.year}/ON${row.next}${row.year}.pdf`;
    expect(
      (
        await db.query(
          "select number,archive_path,public.portal_numbered_archive_path('ordinances',year,number) path from public.ordinances where id=$1",
          [row.id],
        )
      ).rows[0],
    ).toEqual({ number: row.next, archive_path: null, path });
    await db.exec("set role anon");
    try {
      expect(
        (
          await db.query<{ allowed: boolean }>(
            "select public.is_published_numbered_archive_pdf($1) allowed",
            [path],
          )
        ).rows[0].allowed,
      ).toBe(true);
      expect(
        (
          await db.query<{ allowed: boolean }>(
            "select public.is_published_numbered_archive_pdf($1) allowed",
            [originalPaths.get(row.id)],
          )
        ).rows[0].allowed,
      ).toBe(false);
    } finally {
      await db.exec("reset role");
    }
  }
});

test("exact clean, duplicate suffix and prefixed canonical draft conflicts abort transactionally", async () => {
  await openDatabase();
  for (const [index, number] of [
    "001",
    "001-2026",
    "Resolution No. 001-2026",
    "\u00a0Ordinance\u2029No.\u202f001-2026\ufeff",
  ].entries()) {
    await add("resolutions", `collision-${index}`, number, {
      published: false,
    });
    await rejectsWithoutChanges(/Duplicate number or canonical PDF identity/);
    await db.exec("alter table public.resolutions disable trigger user");
    await db.query("delete from public.resolutions where id=$1", [
      `collision-${index}`,
    ]);
    await db.exec("alter table public.resolutions enable trigger user");
  }
  // Both rows are targets: the peer must use the final padded 001, not its
  // original 01 spelling, when checking this ordinary 001-2026 correction.
  await add("ordinances", "padded-canonical-conflict", "001-2026", {
    published: false,
  });
  await rejectsWithoutChanges(/Duplicate number or canonical PDF identity/);
});

test("missing, changed or explicitly bound padding targets require fresh review", async () => {
  await openDatabase();
  const original = (
    await db.query<{ row: Record<string, unknown> }>(
      "select to_jsonb(r) row from public.ordinances r where id='water-safety'",
    )
  ).rows[0].row;
  for (const mutation of [
    "update public.ordinances set number='1-2026' where id='water-safety'",
    "update public.ordinances set year=2025,date_approved='2025-11-09' where id='water-safety'",
    `update public.ordinances set content_scope='executive',office_id='${executiveOffice}' where id='water-safety'`,
    "delete from public.ordinances where id='water-safety'",
    "update public.ordinances set archive_path='Ordinance/2026/Original.pdf' where id='water-safety'",
  ]) {
    await db.exec("alter table public.ordinances disable trigger user");
    await db.exec(mutation);
    await db.exec("alter table public.ordinances enable trigger user");
    await rejectsWithoutChanges(/reviewed padding record/);
    await db.exec("alter table public.ordinances disable trigger user");
    await db.exec("delete from public.ordinances where id='water-safety'");
    await db.query(
      "insert into public.ordinances select * from jsonb_populate_record(null::public.ordinances,$1::jsonb)",
      [JSON.stringify(original)],
    );
    await db.exec("alter table public.ordinances enable trigger user");
  }
  await db.exec(apply);
  await db.exec("alter table public.ordinances disable trigger user");
  await db.exec(
    "update public.ordinances set archive_path='Ordinance/2026/Reviewed.pdf' where id='water-safety'",
  );
  await db.exec("alter table public.ordinances enable trigger user");
  const alreadyCorrected = await snapshot();
  await db.exec(apply);
  expect(await snapshot()).toEqual(alreadyCorrected);
});

test("more than 250 candidates fails before changing any row", async () => {
  await openDatabase();
  await db.exec(`
    alter table public.resolutions disable trigger user;
    insert into public.resolutions(id,number,title,date_approved,year,author,status,summary,office_id,content_scope,published,sort_order)
    select 'limit-'||n,('LIMIT'||n)::text,'Preserved','2026-11-09',2026,'','Approved','',
     '${legislativeOffice}','legislative',false,0 from generate_series(1,247) n;
    update public.resolutions set number=replace(id,'limit-','900')||'-2026' where id like 'limit-%';
    alter table public.resolutions enable trigger user;
  `);
  await rejectsWithoutChanges(/More than 250 matching documents/);
});

test("unexpected or disabled triggers abort and preserve their original states", async () => {
  await openDatabase();
  await db.exec(`
    create function public.cleanup_extra_guard() returns trigger language plpgsql as $$begin return new;end$$;
    create trigger extra_guard before update on public.resolutions for each row execute function public.cleanup_extra_guard();
  `);
  await rejectsWithoutChanges(
    /Unexpected, missing or disabled document trigger/,
  );
  await db.exec("drop trigger extra_guard on public.resolutions");
  await db.exec(
    "alter table public.resolutions disable trigger update_timestamp",
  );
  await rejectsWithoutChanges(
    /Unexpected, missing or disabled document trigger/,
  );
});

test("a late audit or deferred-check failure rolls back number edits and trigger changes", async () => {
  await openDatabase();
  await db.exec(`
    create or replace function public.portal_audit() returns trigger language plpgsql security definer set search_path='' as $$begin return new;end$$;
  `);
  await rejectsWithoutChanges(/Audit check failed/);
  await db.exec(`
    create or replace function public.portal_check_positions() returns trigger language plpgsql security definer set search_path='' as $$begin raise exception 'Injected deferred failure';return null;end$$;
  `);
  await rejectsWithoutChanges(/Injected deferred failure/);
});
