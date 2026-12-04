import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { decodeRecord } from "../../lib/content/schema";
import { readSupabaseCollection } from "../../lib/content/supabase";

const migration = "202612040041_municipal_document_archive_paths.sql";
const kinds = ["agenda", "minutes"] as const;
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
    "municipal_documents",
    "ordinances",
    "resolutions",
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
    const value =
      table === "municipal_documents"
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
    for (const kind of kinds) {
      const position = (
        await db.query<{ position: number }>(
          "select coalesce(max(sort_order),0)+1 position from municipal_documents where office_id=$1 and published and content_scope='legislative'",
          [office],
        )
      ).rows[0].position;
      await db.query(
        "insert into municipal_documents(id,title,description,date,file_url,document_type,session_id,office_id,content_scope,published,sort_order) values($1,$1,'Preserved body','2026-11-09',$2,$3,'archive-session',$4,'legislative',true,$5)",
        [
          `archive-${kind}`,
          `https://legacy.example.test/${kind}.pdf`,
          kind,
          office,
          position,
        ],
      );
    }
  });
  before = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});
test.afterAll(async () => await db?.close());

test("migration preserves legacy documents, identities, permissions and trigger definitions", async () => {
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await db.query(
        "select id from municipal_documents where archive_path is not null",
      )
    ).rows,
  ).toEqual([]);
  expect(
    (
      await db.query(
        "select is_nullable from information_schema.columns where table_schema='public' and table_name='municipal_documents' and column_name='archive_path'",
      )
    ).rows,
  ).toEqual([{ is_nullable: "YES" }]);
});

test("assigned editors bind Agenda and Minutes PDFs without replacing legacy URLs", async () => {
  for (const kind of kinds) {
    const folder = kind === "agenda" ? "Agenda" : "Minutes";
    await as("legislative", async () => {
      expect(
        (
          await db.query(
            "update municipal_documents set archive_path=$1 where id=$2 returning id",
            [`${folder}/2026/Record (1)_final.PDF`, `archive-${kind}`],
          )
        ).rows,
      ).toEqual([{ id: `archive-${kind}` }]);
    });
    await as("anon", async () => {
      expect(
        (
          await db.query(
            "select archive_path,file_url,description from municipal_documents where id=$1",
            [`archive-${kind}`],
          )
        ).rows,
      ).toEqual([
        {
          archive_path: `${folder}/2026/Record (1)_final.PDF`,
          file_url: `https://legacy.example.test/${kind}.pdf`,
          description: "Preserved body",
        },
      ]);
    });
  }
});

test("anonymous access stops on unpublish and soft delete while paths remain recoverable", async () => {
  await as("legislative", async () => {
    await db.query(
      "update municipal_documents set published=false where id='archive-agenda'",
    );
    await db.query(
      "update municipal_documents set deleted_at=now() where id='archive-minutes'",
    );
  });
  await as("anon", async () => {
    expect(
      (
        await db.query(
          "select id from municipal_documents where id in ('archive-agenda','archive-minutes')",
        )
      ).rows,
    ).toEqual([]);
  });
  expect(
    (
      await db.query(
        "select id from municipal_documents where id in ('archive-agenda','archive-minutes') and archive_path is not null",
      )
    ).rows,
  ).toHaveLength(2);
  await as("legislative", async () => {
    await db.query(
      "update municipal_documents set published=true,sort_order=1 where id='archive-agenda'",
    );
    await db.query(
      "update municipal_documents set deleted_at=null where id='archive-minutes'",
    );
  });
});

test("database rejects unsafe paths and mismatched folder, date year, scope or type", async () => {
  await as("legislative", async () => {
    for (const path of [
      "Agenda/2025/a.pdf",
      "Minutes/2026/a.pdf",
      "Agendas/2026/a.pdf",
      "Agenda/2026/../a.pdf",
      "Agenda/2026/a..pdf",
      "Agenda/2026/a\\b.pdf",
      "Agenda/2026/a%2f.pdf",
      "Agenda/2026/a.pdf?download=1",
      "Agenda/2026/a.pdf#page=1",
      "Agenda/2026/é.pdf",
      "Agenda/2026/a\n.pdf",
      `Agenda/2026/${"a".repeat(177)}.pdf`,
    ])
      await expect(
        db.query(
          "update municipal_documents set archive_path=$1 where id='archive-agenda'",
          [path],
        ),
        path,
      ).rejects.toMatchObject({ code: "23514" });
    for (const type of [null, "executive-order"])
      await expect(
        db.query(
          "update municipal_documents set document_type=$1 where id='archive-agenda'",
          [type],
        ),
      ).rejects.toMatchObject({ code: "23514" });
  });
  // Superadmin can manage both branches; an archive reference still cannot be moved out of Legislative scope.
  await as("superadmin", async () => {
    await expect(
      db.query(
        "update municipal_documents set content_scope='executive',office_id=$1,document_type=null,session_id=null,term_id=null where id='archive-agenda'",
        [executiveOffice],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

test("viewers, other offices and anonymous callers cannot alter archive bindings", async () => {
  for (const user of ["viewer", "executive", "anon"] as const)
    await as(user, async () => {
      const change = db.query(
        "update municipal_documents set archive_path=null where id='archive-agenda' returning id",
      );
      if (user === "anon")
        await expect(change).rejects.toMatchObject({ code: "42501" });
      else expect((await change).rows).toEqual([]);
    });
  expect(
    (
      await db.query<{ archive_path: string }>(
        "select archive_path from municipal_documents where id='archive-agenda'",
      )
    ).rows[0].archive_path,
  ).toBe("Agenda/2026/Record (1)_final.PDF");
});

test("one nondeleted record owns each date-based PDF path, including unpublished records", async () => {
  await as("legislative", async () => {
    const insert = (id: string, deleted: boolean) =>
      db.query(
        `insert into municipal_documents(id,title,description,date,file_url,document_type,session_id,office_id,content_scope,published,archive_path,deleted_at)
       select $1,title,description,date,file_url,document_type,session_id,office_id,content_scope,false,archive_path,case when $2 then now() else null end
       from municipal_documents where id='archive-agenda'`,
        [id, deleted],
      );
    await expect(
      insert("archive-agenda-duplicate", false),
    ).rejects.toMatchObject({ code: "23505" });
    await insert("archive-agenda-deleted", true);
    await expect(
      db.query(
        "update municipal_documents set deleted_at=null where id='archive-agenda-deleted'",
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });
  await as("anon", async () => {
    expect(
      (
        await db.query(
          "select id from municipal_documents where id='archive-agenda-deleted'",
        )
      ).rows,
    ).toEqual([]);
  });
});

test("public adapter reads archive paths with published, nondeleted Legislative filters and keeps legacy attachments", async () => {
  for (const kind of kinds) {
    const row = {
      id: `archive-${kind}`,
      title: "Session document",
      description: "Preserved body",
      date: "2026-11-09",
      document_type: kind,
      content_scope: "legislative",
      is_sample: false,
      archive_path: `${kind === "agenda" ? "Agenda" : "Minutes"}/2026/Record (1)_final.PDF`,
      file_url: `https://legacy.example.test/${kind}.pdf`,
    };
    expect(decodeRecord("documents", row)).toMatchObject({
      archivePath: row.archive_path,
      fileUrl: row.file_url,
    });
    const rows = await readSupabaseCollection(
      "documents",
      {
        url: "https://fixture.supabase.test",
        key: "sb_publishable_fixture",
      },
      async (url, init) => {
        const params = new URL(url).searchParams;
        expect(params.get("select")).toContain("archive_path");
        expect(params.get("published")).toBe("eq.true");
        expect(params.get("deleted_at")).toBe("is.null");
        expect(params.get("content_scope")).toBe("eq.legislative");
        expect(params.get("document_type")).toBe(`eq.${kind}`);
        expect(init.cache).toBe("no-store");
        return new Response(JSON.stringify([row]), {
          headers: { "content-range": "0-0/1" },
        });
      },
      { content_scope: "legislative", document_type: kind },
    );
    expect(rows[0]).toMatchObject({
      archivePath: row.archive_path,
      fileUrl: row.file_url,
    });
  }
});
