import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { parseLegislative } from "../../lib/legislative/validation";
import { decodeRecord } from "../../lib/content/schema";
import { readSupabaseCollection } from "../../lib/content/supabase";

const migration = "202612030040_legislative_archive_paths.sql";
const tables = ["ordinances", "resolutions"] as const;
const users = {
  superadmin: "00000000-0000-4000-8000-000000000001",
  legislative: "00000000-0000-4000-8000-000000000002",
  executive: "00000000-0000-4000-8000-000000000003",
  viewer: "00000000-0000-4000-8000-000000000004",
};
test.describe.configure({ mode: "serial" });
let db: PGlite;
let office: string;
let executiveOffice: string;
let before: Record<string, unknown>;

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
  ]) {
    const value = tables.includes(table as (typeof tables)[number])
      ? "to_jsonb(r)-'archive_path'"
      : "to_jsonb(r)";
    output[table] = (
      await db.query(
        `select ${value} row from ${table} r order by ${value}::text`,
      )
    ).rows;
  }
  output.policies = (
    await db.query(
      "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
    )
  ).rows;
  output.triggers = (
    await db.query(
      "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
    )
  ).rows;
  return output;
}

test.beforeAll(async () => {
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
    .filter((file) => file.endsWith(".sql") && file < migration)
    .sort()) {
    if (file === "202609300002_media.sql") continue;
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    if (file === "202610010005_legislative_modules.sql")
      await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  }
  for (const [name, id] of Object.entries(users))
    await db.query("insert into auth.users values($1,$2)", [
      id,
      `${name}@test.local`,
    ]);
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [users.superadmin],
  );
  office = (
    await db.query<{ id: string }>(
      "select id from departments where department='legislative' and active and archived_at is null limit 1",
    )
  ).rows[0].id;
  executiveOffice = (
    await db.query<{ id: string }>(
      "select id from departments where department='executive' and active and archived_at is null and parent_department_id is null limit 1",
    )
  ).rows[0].id;
  await as("superadmin", async () => {
    for (const [name, assigned, role, level] of [
      ["legislative", office, "editor", "editor"],
      ["executive", executiveOffice, "editor", "editor"],
      ["viewer", office, "viewer", "viewer"],
    ])
      await db.query("select manage_staff($1,$2,true,$3,$4::jsonb,false)", [
        users[name as keyof typeof users],
        role,
        name,
        JSON.stringify([{ office_id: assigned, permission_level: level }]),
      ]);
    await db.query(
      "insert into legislative_terms(id,name,start_date,end_date) values('10000000-0000-4000-8000-000000000001','17th','2025-07-01','2028-06-30')",
    );
    await db.query(
      "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,published,sort_order) values('archive-session','Archive session','1','2026-11-09','Regular session','',array[]::text[],'/images/department-placeholder.svg',$1,'legislative',true,1)",
      [office],
    );
  });
  before = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});
test.afterAll(async () => await db?.close());

test("migration adds optional archive paths without rewriting content, legacy URLs, permissions or triggers", async () => {
  expect(await snapshot()).toEqual(before);
  for (const table of tables)
    expect(
      (await db.query(`select id from ${table} where archive_path is not null`))
        .rows,
    ).toEqual([]);
  expect(
    (
      await db.query(
        "select column_name from information_schema.columns where table_name='municipal_documents' and column_name='archive_path'",
      )
    ).rows,
  ).toEqual([]);
});

test("assigned Legislative editor attaches archive paths while public reads honor publication", async () => {
  await as("legislative", async () => {
    for (const table of tables) {
      const folder = table === "ordinances" ? "Ordinance" : "Resolution";
      const position = (
        await db.query<{ position: number }>(
          `select coalesce(max(sort_order),0)+1 position from ${table} where office_id=$1 and published`,
          [office],
        )
      ).rows[0].position;
      await db.query(
        `insert into ${table}(id,number,title,date_approved,year,author,status,summary,pdf_url,approval_mode,office_id,content_scope,published,sort_order,archive_path) values($1,$1,'Archive record','2026-11-09',2026,'','Approved','Verified full text','https://legacy.example.test/retained.pdf','mass_motion',$2,'legislative',true,$3,$4)`,
        [
          `archive-${table}`,
          office,
          position,
          `${folder}/2026/Record (1)_final.PDF`,
        ],
      );
    }
  });
  for (const table of tables) {
    await as("anon", async () => {
      expect(
        (
          await db.query(
            `select archive_path,pdf_url from ${table} where id=$1`,
            [`archive-${table}`],
          )
        ).rows,
      ).toEqual([
        {
          archive_path: `${table === "ordinances" ? "Ordinance" : "Resolution"}/2026/Record (1)_final.PDF`,
          pdf_url: "https://legacy.example.test/retained.pdf",
        },
      ]);
    });
    await as("superadmin", async () => {
      await db.query(`update ${table} set published=false where id=$1`, [
        `archive-${table}`,
      ]);
    });
    await as("anon", async () => {
      expect(
        (
          await db.query(`select id from ${table} where id=$1`, [
            `archive-${table}`,
          ])
        ).rows,
      ).toEqual([]);
    });
    await as("superadmin", async () => {
      await db.query(
        `update ${table} set published=true,sort_order=1 where id=$1`,
        [`archive-${table}`],
      );
    });
  }
});

test("direct database writes reject traversal, wrong type/year and invalid filenames", async () => {
  await as("legislative", async () => {
    for (const table of tables) {
      const folder = table === "ordinances" ? "Ordinance" : "Resolution";
      for (const path of [
        `${folder}/2025/record.pdf`,
        `Resolutions/2026/record.pdf`,
        `${folder}/2026/../record.pdf`,
        `${folder}/2026/a..pdf`,
        `${folder}/2026/a\\b.pdf`,
        `${folder}/2026/a%2f.pdf`,
        `${folder}/2026/a.pdf?download=1`,
        `${folder}/2026/a.pdf#page=1`,
        `${folder}/2026/é.pdf`,
        `${folder}/2026/a\n.pdf`,
        `${folder}/2026/${"a".repeat(177)}.pdf`,
      ])
        await expect(
          db.query(`update ${table} set archive_path=$1 where id=$2`, [
            path,
            `archive-${table}`,
          ]),
          path,
        ).rejects.toMatchObject({ code: "23514" });
    }
  });
});

test("viewers, Executive-only editors and anonymous callers cannot alter archive bindings", async () => {
  for (const user of ["viewer", "executive", "anon"] as const)
    await as(user, async () => {
      for (const table of tables) {
        const change = db.query(
          `update ${table} set archive_path=null where id=$1 returning id`,
          [`archive-${table}`],
        );
        if (user === "anon")
          await expect(change).rejects.toMatchObject({ code: "42501" });
        else expect((await change).rows).toEqual([]);
      }
    });
  for (const table of tables)
    expect(
      (
        await db.query<{ archive_path: string }>(
          `select archive_path from ${table} where id=$1`,
          [`archive-${table}`],
        )
      ).rows[0].archive_path,
    ).toContain("/2026/Record (1)_final.PDF");
});

function form() {
  const value = new FormData();
  for (const [key, input] of Object.entries({
    title: "Resolution",
    number: "232-2026",
    date_approved: "2026-11-09",
    year: "2026",
    summary: "Full text",
    approval_mode: "mass_motion",
    committee_id: "committee",
    session_id: "session",
  }))
    value.set(key, input);
  return value;
}

test("filename-only saves derive folders, preserve legacy PDFs, handle older clients and explicit removal", () => {
  for (const collection of tables) {
    const input = form();
    const folder = collection === "ordinances" ? "Ordinance" : "Resolution";
    const existing = {
      id: "existing",
      published: true,
      archive_path: `${folder}/2026/original.pdf`,
      pdf_url: "https://legacy.example.test/retained.pdf",
    };
    expect(parseLegislative(collection, input, existing).archive_path).toBe(
      existing.archive_path,
    );
    input.set("year", "2027");
    input.set("date_approved", "2027-11-09");
    expect(parseLegislative(collection, input, existing).archive_path).toBe(
      `${folder}/2027/original.pdf`,
    );
    input.set("archive_filename", "RN2322026.pdf");
    const saved = parseLegislative(collection, input, existing);
    expect(saved.archive_path).toBe(`${folder}/2027/RN2322026.pdf`);
    expect(saved).not.toHaveProperty("pdf_url");
    input.set("archive_filename", "");
    expect(
      parseLegislative(collection, input, existing).archive_path,
    ).toBeNull();
    input.set("archive_filename", "Resolution/2026/RN2322026.pdf");
    expect(() => parseLegislative(collection, input, existing)).toThrow();
    input.append("archive_filename", "other.pdf");
    expect(() => parseLegislative(collection, input, existing)).toThrow(
      "one archive PDF filename",
    );
  }
});

test("public adapter selects and decodes an archive path independently of a legacy PDF URL", async () => {
  for (const collection of tables) {
    const row = {
      id: "existing",
      number: "232-2026",
      title: "Resolution",
      date_approved: "2026-11-09",
      year: 2026,
      author: "",
      status: "Approved",
      summary: "Full text",
      is_sample: false,
      archive_path: `${collection === "ordinances" ? "Ordinance" : "Resolution"}/2026/RN2322026.pdf`,
      pdf_url: "https://legacy.example.test/retained.pdf",
    };
    expect(decodeRecord(collection, row)).toMatchObject({
      archivePath: row.archive_path,
      pdfUrl: row.pdf_url,
    });
    const rows = await readSupabaseCollection(
      collection,
      { url: "https://fixture.supabase.test", key: "sb_publishable_fixture" },
      async (url) => {
        const params = new URL(url).searchParams;
        expect(params.get("select")).toContain("archive_path");
        expect(params.get("published")).toBe("eq.true");
        return new Response(JSON.stringify([row]), {
          headers: { "content-range": "0-0/1" },
        });
      },
    );
    expect(rows[0].archivePath).toBe(row.archive_path);
  }
});
