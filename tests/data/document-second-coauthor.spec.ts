import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const migration = "202612160043_document_second_coauthor.sql";
const current = "10000000-0000-4000-8000-000000000001";
const past = "10000000-0000-4000-8000-000000000002";
const users = {
  superadmin: "00000000-0000-4000-8000-000000000001",
  legislative: "00000000-0000-4000-8000-000000000002",
  executive: "00000000-0000-4000-8000-000000000003",
  viewer: "00000000-0000-4000-8000-000000000004",
};
const tables = ["ordinances", "resolutions"] as const;
type Table = (typeof tables)[number];
type JsonRow = { id: string; row: Record<string, unknown> };
let db: PGlite;
let offices: Record<string, string>;
let committee: string;
let preserved: Record<string, unknown>;
let original: Record<Table, JsonRow[]>;
let guards: unknown[];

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
async function rows(table: string): Promise<JsonRow[]> {
  return (
    await db.query<JsonRow>(
      `select id::text id,to_jsonb(r) row from ${table} r order by id`,
    )
  ).rows;
}
async function unrelated() {
  const snapshot: Record<string, unknown> = {};
  for (const table of [
    "officials",
    "committees",
    "committee_master",
    "sessions",
    "municipal_documents",
    "legislative_terms",
    "departments",
    "staff_accounts",
    "user_office_access",
    "audit_logs",
    "storage.objects",
  ])
    snapshot[table] = (
      await db.query(
        `select to_jsonb(r) row from ${table} r order by to_jsonb(r)::text`,
      )
    ).rows;
  snapshot.policies = (
    await db.query(
      "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
    )
  ).rows;
  return snapshot;
}
async function triggerSnapshot() {
  return (
    await db.query(
      "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
    )
  ).rows;
}
async function document(
  table: Table,
  id: string,
  overrides: Record<string, unknown> = {},
) {
  const record: Record<string, unknown> = {
    id,
    number: id,
    title: `Document ${id}`,
    date_approved: "2026-11-18",
    year: 2026,
    author: "",
    co_author: null,
    status: "Approved",
    summary: "Preserved complete body",
    office_id: offices["legislative-access"],
    content_scope: "legislative",
    approval_mode: "mass_motion",
    committee_id: committee,
    ...overrides,
  };
  const columns = Object.keys(record);
  return db.query(
    `insert into ${table}(${columns.join(",")}) values(${columns.map((_, i) => `$${i + 1}`).join(",")}) returning approval_mode,author_id,co_author_id,co_author_2_id,session_id,term_id`,
    Object.values(record),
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
    if (file === "202611130018_transparency_access.sql") {
      offices = Object.fromEntries(
        (
          await db.query<{ id: string; slug: string }>(
            "select id,slug from departments union all select department_id id,slug from department_slug_aliases",
          )
        ).rows.map((r) => [r.slug, r.id]),
      );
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
        for (const [user, office, role, level] of [
          ["legislative", "legislative-access", "admin", "manager"],
          ["executive", "municipal-health", "admin", "manager"],
          ["viewer", "legislative-access", "viewer", "viewer"],
        ])
          await db.query("select manage_staff($1,$2,true,$3,$4::jsonb,false)", [
            users[user as keyof typeof users],
            role,
            user,
            JSON.stringify([
              { office_id: offices[office], permission_level: level },
            ]),
          ]);
      });
    }
    if (file === "202611160019_legislative_terms.sql")
      await as("superadmin", async () => {
        for (const [id, name, start, end] of [
          [current, "17th", "2025-07-01", "2028-06-30"],
          [past, "16th", "2022-07-01", "2025-06-30"],
        ])
          await db.query(
            "insert into legislative_terms(id,name,start_date,end_date) values($1,$2,$3,$4)",
            [id, name, start, end],
          );
      });
  }
  await as("superadmin", async () => {
    for (const [id, role, term] of [
      ["sb-a", "SANGGUNIANG_BAYAN", current],
      ["sb-b", "SANGGUNIANG_BAYAN", current],
      ["sb-c", "SANGGUNIANG_BAYAN", current],
      ["vice", "MUNICIPAL_VICE_MAYOR", current],
      ["past-sb", "SANGGUNIANG_BAYAN", past],
    ])
      await db.query(
        "insert into officials(id,name,role,description,branch,legislative_role,office_id,content_scope,term_id) values($1,$1,'Official','','legislative',$2,$3,'legislative',$4)",
        [id, role, offices["legislative-access"], term],
      );
    for (const [id, date] of [
      ["unique-session", "2026-11-18"],
      ["regular-session", "2026-11-19"],
      ["special-session", "2026-11-19"],
      ["past-session", "2024-11-18"],
    ]) {
      const position = (
        await db.query<{ position: number }>(
          "select coalesce(max(sort_order),0)+1 position from sessions where office_id=$1 and published",
          [offices["legislative-access"]],
        )
      ).rows[0].position;
      await db.query(
        "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,sort_order) values($1,$1,'1',$2,'Regular session','',array[]::text[],'/images/department-placeholder.svg',$3,'legislative',$4)",
        [id, date, offices["legislative-access"], position],
      );
    }
    for (const term of [current, past]) {
      const id = (
        await db.query<{ id: string }>(
          "select id from committees where term_id=$1 order by sort_order,id limit 1",
          [term],
        )
      ).rows[0].id;
      if (term === current) committee = id;
    }
    // Preserve both a genuine legacy text-only record and a linked authored one.
    await db.query(
      "update ordinances set date_approved='2026-11-18',year=2026,session_id='unique-session',committee_id=$1 where id='water-safety'",
      [committee],
    );
    await db.query(
      "update resolutions set date_approved='2026-11-18',year=2026,author_id='sb-a',co_author_id='sb-b',session_id='unique-session',committee_id=$1 where id='health-outreach'",
      [committee],
    );
  });
  original = {
    ordinances: await rows("ordinances"),
    resolutions: await rows("resolutions"),
  };
  preserved = await unrelated();
  guards = await triggerSnapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});
test.afterAll(async () => await db.close());

test("043 preserves all existing data, trigger identities, RLS, and first coauthors", async () => {
  for (const table of tables)
    expect(await rows(table)).toEqual(
      original[table].map(({ id, row }) => ({
        id,
        row: { ...row, co_author_2_id: null },
      })),
    );
  expect(await unrelated()).toEqual(preserved);
  expect(await triggerSnapshot()).toEqual(guards);
  for (const name of [
    "portal_legislative_relations",
    "portal_document_session_authors",
    "portal_term_assignment",
    "portal_protect_legislative_reference",
    "protect_document_session_authors",
  ])
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated',$1,'execute') allowed",
          [`public.${name}()`],
        )
      ).rows,
    ).toEqual([{ allowed: false }]);
});

test("both document types accept two distinct same-term SB coauthors and publish without new permissions", async () => {
  await as("legislative", async () => {
    for (const table of tables) {
      const position = (
        await db.query<{ position: number }>(
          `select coalesce(max(sort_order),0)+1 position from ${table} where office_id=$1 and published`,
          [offices["legislative-access"]],
        )
      ).rows[0].position;
      expect(
        (
          await document(table, `${table}-two`, {
            approval_mode: "authored",
            author_id: "sb-a",
            co_author_id: "sb-b",
            co_author_2_id: "sb-c",
            published: true,
            sort_order: position,
          })
        ).rows,
      ).toEqual([
        {
          approval_mode: "authored",
          author_id: "sb-a",
          co_author_id: "sb-b",
          co_author_2_id: "sb-c",
          session_id: "unique-session",
          term_id: current,
        },
      ]);
    }
  });
  await as("anon", async () => {
    for (const table of tables)
      expect(
        (
          await db.query(`select co_author_2_id from ${table} where id=$1`, [
            `${table}-two`,
          ])
        ).rows,
      ).toEqual([{ co_author_2_id: "sb-c" }]);
  });
  for (const user of ["viewer", "executive"] as const)
    await as(user, async () => {
      for (const table of tables) {
        await expect(
          document(table, `${user}-forbidden`, {
            approval_mode: "authored",
            author_id: "sb-a",
            co_author_id: "sb-b",
            co_author_2_id: "sb-c",
          }),
        ).rejects.toThrow();
        expect(
          (
            await db.query(
              `update ${table} set co_author_2_id=null where id=$1 returning id`,
              [`${table}-two`],
            )
          ).rows,
        ).toEqual([]);
      }
    });
});

test("forged, duplicate, wrong-term, non-SB, incomplete and mass-motion authorship all fail atomically", async () => {
  const foreignOfficial = (
    await db.query<{ id: string }>(
      "select id from officials where content_scope='executive' limit 1",
    )
  ).rows[0].id;
  await as("legislative", async () => {
    for (const table of tables) {
      const before = await rows(table);
      for (const override of [
        { co_author_2_id: "sb-a" },
        { co_author_2_id: "sb-b" },
        { author_id: "sb-b" },
        { co_author_id: null },
        { author_id: null },
        { co_author_2_id: "past-sb" },
        { co_author_2_id: "vice" },
        { co_author_2_id: foreignOfficial },
        { co_author_2_id: "nonexistent" },
        { approval_mode: "mass_motion" },
      ])
        await expect(
          document(table, "invalid", {
            approval_mode: "authored",
            author_id: "sb-a",
            co_author_id: "sb-b",
            co_author_2_id: "sb-c",
            ...override,
          }),
        ).rejects.toThrow();
      expect(await rows(table)).toEqual(before);
      await expect(
        db.query(
          `update ${table} set approval_mode='mass_motion',author_id=null,co_author_id=null,author='',co_author=null where id=$1`,
          [`${table}-two`],
        ),
      ).rejects.toThrow();
      await expect(
        document(table, "duplicate-first", {
          approval_mode: "authored",
          author_id: "sb-a",
          co_author_id: "sb-a",
        }),
      ).rejects.toThrow("different members");
    }
  });
});

test("a second-only referenced official cannot change term, ownership, role or be deleted", async () => {
  await as("superadmin", async () => {
    await expect(
      db.exec(
        "update officials set term_id='10000000-0000-4000-8000-000000000002' where id='sb-c'",
      ),
    ).rejects.toThrow("referenced");
    await expect(
      db.exec(
        "update officials set legislative_role='MUNICIPAL_VICE_MAYOR' where id='sb-c'",
      ),
    ).rejects.toThrow("must remain a Sangguniang Bayan");
    await expect(
      db.query(
        "update officials set content_scope='executive',office_id=$1,branch='executive',legislative_role=null,term_id=null where id='sb-c'",
        [offices["municipal-health"]],
      ),
    ).rejects.toThrow();
    await expect(
      db.exec("delete from officials where id='sb-c'"),
    ).rejects.toThrow();
  });
  expect(
    (
      await db.query(
        "select legislative_role,term_id from officials where id='sb-c'",
      )
    ).rows,
  ).toEqual([{ legislative_role: "SANGGUNIANG_BAYAN", term_id: current }]);
});

test("first-only, mass-motion, legacy edits and timestamp-only updates remain compatible", async () => {
  await as("legislative", async () => {
    for (const table of tables) {
      await document(table, `${table}-first-only`, {
        approval_mode: "authored",
        author_id: "sb-a",
        co_author_id: "sb-b",
      });
      await document(table, `${table}-mass`);
      await db.query(
        `update ${table} set approval_mode='mass_motion',author_id=null,co_author_id=null,co_author_2_id=null,author='',co_author=null where id=$1`,
        [`${table}-two`],
      );
      await expect(
        db.query(`update ${table} set approval_mode='authored' where id=$1`, [
          `${table}-two`,
        ]),
      ).rejects.toThrow("Choose one author");
    }
    await db.exec(
      "update ordinances set title='Legacy title clarified' where id='water-safety'",
    );
    const legacy = (
      await db.query<{ id: string }>(
        "select id from resolutions where term_id is null and session_id is null limit 1",
      )
    ).rows[0].id;
    await db.query("update resolutions set updated_at=now() where id=$1", [
      legacy,
    ]);
    expect(
      (
        await db.query(
          "select term_id,session_id,co_author_2_id from resolutions where id=$1",
          [legacy],
        )
      ).rows,
    ).toEqual([{ term_id: null, session_id: null, co_author_2_id: null }]);
  });
});
