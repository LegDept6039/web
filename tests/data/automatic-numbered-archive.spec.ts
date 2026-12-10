import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { expectedArchiveDocumentPath } from "../../lib/legislative/archive-path";

const migration = "202612100042_automatic_numbered_archive_lookup.sql";
const tables = ["ordinances", "resolutions"] as const;
type Collection = (typeof tables)[number];
const superadmin = "00000000-0000-4000-8000-000000000001";
let db: PGlite;
let legislativeOffice: string;
let executiveOffice: string;
let before: Record<string, unknown>;
test.describe.configure({ mode: "serial" });

async function as<T>(role: "anon" | "superadmin", run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    role === "anon" ? "" : superadmin,
  ]);
  await db.exec(`set role ${role === "anon" ? "anon" : "authenticated"}`);
  try {
    return await run();
  } finally {
    await db.exec(
      "reset role;select set_config('request.jwt.claim.sub','',false)",
    );
  }
}

function folder(table: Collection) {
  return table === "resolutions" ? "Resolution" : "Ordinance";
}

function expected(table: Collection, number: string) {
  return expectedArchiveDocumentPath(table, 2026, number);
}

async function add(
  table: Collection,
  id: string,
  number: string,
  options: {
    published?: boolean;
    archivePath?: string | null;
    scope?: "legislative" | "executive";
  } = {},
) {
  const scope = options.scope ?? "legislative";
  const published = options.published ?? true;
  const office = scope === "legislative" ? legislativeOffice : executiveOffice;
  await as("superadmin", async () => {
    const position = (
      await db.query<{ position: number }>(
        `select coalesce(max(sort_order),0)+1 position from public.${table} where office_id=$1 and content_scope=$2 and published`,
        [office, scope],
      )
    ).rows[0].position;
    await db.query(
      `insert into public.${table}(id,number,title,date_approved,year,author,status,summary,pdf_url,approval_mode,office_id,content_scope,published,sort_order,archive_path)
       values($1,$2,'Automatic archive fixture','2026-11-09',2026,'','Approved','Preserved text','https://legacy.example.test/retained.pdf',$3,$4,$5,$6,$7,$8)`,
      [
        id,
        number,
        scope === "legislative" ? "mass_motion" : "authored",
        office,
        scope,
        published,
        published ? position : 0,
        options.archivePath ?? null,
      ],
    );
  });
}

async function published(
  path: string | null,
  role: "anon" | "superadmin" = "anon",
) {
  return as(role, async () => {
    const response = await db.query<{ published: boolean }>(
      "select public.is_published_numbered_archive_pdf($1) published",
      [path],
    );
    expect(response.rows).toHaveLength(1);
    expect(typeof response.rows[0].published).toBe("boolean");
    return response.rows[0].published;
  });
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
  await db.query(
    "insert into auth.users values($1,'archive-admin@test.local')",
    [superadmin],
  );
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [superadmin],
  );
  legislativeOffice = (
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
    await db.exec(`
      insert into legislative_terms(id,name,start_date,end_date) values('10000000-0000-4000-8000-000000000042','Archive test term','2025-07-01','2028-06-30');
    `);
    await db.query(
      "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,published,sort_order) values('automatic-archive-session','Archive session','42','2026-11-09','Regular session','',array[]::text[],'/images/department-placeholder.svg',$1,'legislative',true,1)",
      [legislativeOffice],
    );
  });
  for (const table of tables) {
    await add(table, `preserve-auto-${table}`, "PRESERVEAUTO042");
    await add(table, `preserve-explicit-${table}`, "PRESERVEEXPLICIT042", {
      archivePath: `${folder(table)}/2026/Retained (1)_final.PDF`,
    });
    await add(table, `preserve-draft-${table}`, "PRESERVEDRAFT042", {
      published: false,
      archivePath: `${folder(table)}/2026/Private retained.pdf`,
    });
  }
  before = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});

test.afterAll(async () => await db?.close());

test("migration preserves every content value, URL, binding, timestamp, policy and trigger", async () => {
  expect(await snapshot()).toEqual(before);
});

test("immutable SQL paths match numbered TypeScript grammar without losing zeros or case", async () => {
  const numbers = [
    "001",
    "1",
    "0001-2026",
    "  001-2026  ",
    "Resolution No. 001-2026",
    "rEsOlUtIoN nO. 078-A-2026",
    "Ordinance No. AO03-2026",
    "221-2025-2026",
    "221-2026-2026",
    "aB03",
    "a".repeat(80),
    "\u00a0\u1680Resolution\u2000No.\u202f001-2026\ufeff",
    "\u2028Ordinance\u2029No.\u205f001-2026\u3000",
    "",
    "   ",
    "221-2025",
    "../001",
    "001/2026",
    "001\\2026",
    "001.pdf",
    "001..2",
    "001?x=1",
    "001#other",
    "001%2fother",
    "001--A",
    "-001",
    "001-",
    "001 2",
    "AO #2-2026",
    "a".repeat(81),
    "\t001",
    "001\n",
    "Resolution\t001",
    "001\u007f",
    "résolution001",
  ];
  await as("anon", async () => {
    for (const table of tables)
      for (const number of numbers) {
        let wanted: string | null = null;
        try {
          wanted = expected(table, number);
        } catch {
          // The SQL helper returns NULL for the same invalid identity.
        }
        const result = await db.query<{ path: string | null }>(
          "select public.portal_numbered_archive_path($1,2026,$2) path",
          [table, number],
        );
        expect(result.rows[0].path, `${table}: ${JSON.stringify(number)}`).toBe(
          wanted,
        );
      }
    for (const [collection, year, number] of [
      [null, 2026, "001"],
      ["minutes", 2026, "001"],
      ["Resolutions", 2026, "001"],
      ["resolutions", null, "001"],
      ["resolutions", 999, "001"],
      ["resolutions", 10000, "001"],
      ["resolutions", 2026, null],
    ])
      expect(
        (
          await db.query<{ path: string | null }>(
            "select public.portal_numbered_archive_path($1,$2,$3) path",
            [collection, year, number],
          )
        ).rows[0].path,
      ).toBeNull();
    for (const year of [1000, 9999])
      expect(
        (
          await db.query<{ path: string }>(
            "select public.portal_numbered_archive_path('resolutions',$1,'001') path",
            [year],
          )
        ).rows[0].path,
      ).toBe(expectedArchiveDocumentPath("resolutions", year, "001"));
    await expect(
      db.query(
        "select public.portal_numbered_archive_path('resolutions',2026,$1)",
        ["001\u0000"],
      ),
    ).rejects.toMatchObject({ code: "22021" });
  });
});

test("unbound published rows automatically authorize exact leading zeros without a save", async () => {
  for (const table of tables) {
    await add(table, `automatic-zero-${table}`, "001");
    expect(await published(expected(table, "001"))).toBe(true);
    expect(await published(expected(table, "1"))).toBe(false);
    expect(await published(expected(table, "0001"))).toBe(false);
    await add(table, `automatic-one-${table}`, "1");
    expect(await published(expected(table, "1"))).toBe(true);
    expect(await published(expected(table, "001"))).toBe(true);
    expect(
      (
        await db.query<{ archive_path: string | null }>(
          `select archive_path from public.${table} where id=$1`,
          [`automatic-zero-${table}`],
        )
      ).rows[0].archive_path,
    ).toBeNull();
  }
});

test("explicit overrides win and private reservations block another row's automatic PDF", async () => {
  for (const table of tables) {
    const custom = `${folder(table)}/2026/Custom approved.PDF`;
    await add(table, `override-${table}`, "OVERRIDE042", {
      archivePath: custom,
    });
    expect(await published(custom)).toBe(true);
    expect(await published(expected(table, "OVERRIDE042"))).toBe(false);

    const reserved = expected(table, "RESERVED042");
    await add(table, `public-candidate-${table}`, "RESERVED042");
    expect(await published(reserved)).toBe(true);
    await add(table, `private-reservation-${table}`, "PRIVATE042", {
      published: false,
      archivePath: reserved,
    });
    await as("anon", async () => {
      expect(
        (
          await db.query(`select id from public.${table} where id=$1`, [
            `private-reservation-${table}`,
          ])
        ).rows,
      ).toEqual([]);
    });
    expect(await published(reserved)).toBe(false);
    expect(await published(reserved, "superadmin")).toBe(false);
    await as("superadmin", async () => {
      await db.query(
        `update public.${table} set published=true,sort_order=1 where id=$1`,
        [`private-reservation-${table}`],
      );
    });
    expect(await published(reserved)).toBe(true);
    await as("superadmin", async () => {
      await db.query(`update public.${table} set published=false where id=$1`, [
        `private-reservation-${table}`,
      ]);
    });
    expect(await published(reserved)).toBe(false);
  }
});

test("automatic aliases fail closed when more than one published row matches", async () => {
  for (const table of tables) {
    const path = expected(table, "DUPLICATE042");
    await add(table, `duplicate-first-${table}`, "DUPLICATE042");
    await add(
      table,
      `duplicate-second-${table}`,
      "Resolution No. DUPLICATE042-2026",
      {
        published: false,
      },
    );
    expect(await published(path)).toBe(true);
    await as("superadmin", async () => {
      await db.query(
        `update public.${table} set published=true,sort_order=1 where id=$1`,
        [`duplicate-second-${table}`],
      );
    });
    expect(await published(path)).toBe(false);
    await as("superadmin", async () => {
      await db.query(`delete from public.${table} where id=$1`, [
        `duplicate-second-${table}`,
      ]);
    });
    expect(await published(path)).toBe(true);
  }
});

test("unpublication and deletion immediately revoke the last automatic or explicit grant", async () => {
  for (const table of tables)
    for (const explicit of [false, true]) {
      const number = `LIVE${explicit ? "EXPLICIT" : "AUTO"}042`;
      const id = `live-${explicit ? "explicit" : "auto"}-${table}`;
      const path = explicit
        ? `${folder(table)}/2026/Live explicit.pdf`
        : expected(table, number);
      await add(table, id, number, { archivePath: explicit ? path : null });
      expect(await published(path)).toBe(true);
      await as("superadmin", async () => {
        await db.query(
          `update public.${table} set published=false where id=$1`,
          [id],
        );
      });
      expect(await published(path)).toBe(false);
      await as("superadmin", async () => {
        await db.query(
          `update public.${table} set published=true,sort_order=1 where id=$1`,
          [id],
        );
      });
      expect(await published(path)).toBe(true);
      await as("superadmin", async () => {
        await db.query(`delete from public.${table} where id=$1`, [id]);
      });
      expect(await published(path)).toBe(false);
    }
});

test("scope, path case, folder, year, invalid grammar and unsupported document types deny", async () => {
  for (const table of tables) {
    await add(table, `executive-${table}`, "EXECUTIVE042", {
      scope: "executive",
    });
    await add(table, `draft-${table}`, "DRAFT042", { published: false });
    expect(await published(expected(table, "EXECUTIVE042"))).toBe(false);
    expect(await published(expected(table, "DRAFT042"))).toBe(false);
    const path = expected(table, "001");
    for (const invalid of [
      path.replace("/2026/", "/2025/"),
      path.toLowerCase(),
      path.replace(".pdf", ".PDF"),
      path.replace("RN", "rn").replace("ON", "on"),
      path.replace("/2026/", "/02026/"),
      path.replace("/2026/", "/0000/"),
      `${path}?download=1`,
      `${path}#page=1`,
      `${path}\n`,
      `/${path}`,
      path.replace("/2026/", "/2026/../"),
      `${folder(table)}/2026/a..pdf`,
      `${folder(table)}/2026/a\\b.pdf`,
      `${folder(table)}/2026/a%2f.pdf`,
      `${folder(table)}/2026/${"a".repeat(177)}.pdf`,
      `${folder(table)}/2026/é.pdf`,
    ])
      expect(await published(invalid), invalid).toBe(false);
  }
  for (const path of [
    null,
    "",
    "Minutes/2026/MINUTE09112026.pdf",
    "Agenda/2026/AGENDA09112026.pdf",
  ])
    expect(await published(path)).toBe(false);
});

test("public functions have narrow boolean-only grants and valid targeted lookup indexes", async () => {
  const functions = (
    await db.query<{
      proname: string;
      provolatile: string;
      prosecdef: boolean;
      proconfig: string[];
      result: string;
      anon_execute: boolean;
      authenticated_execute: boolean;
      other_execute: boolean;
      public_execute: boolean;
    }>(`
      select p.proname,p.provolatile,p.prosecdef,p.proconfig,pg_get_function_result(p.oid) result,
       has_function_privilege('anon',p.oid,'execute') anon_execute,
       has_function_privilege('authenticated',p.oid,'execute') authenticated_execute,
       has_function_privilege('service_role',p.oid,'execute') other_execute,
       exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') public_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('portal_numbered_archive_path','is_published_numbered_archive_pdf')
      order by p.proname
    `)
  ).rows;
  expect(functions).toHaveLength(2);
  for (const fn of functions) {
    expect(fn.anon_execute).toBe(true);
    expect(fn.authenticated_execute).toBe(true);
    expect(fn.other_execute).toBe(false);
    expect(fn.public_execute).toBe(false);
    expect(fn.proconfig).toEqual(['search_path=""']);
  }
  expect(functions[0]).toMatchObject({
    proname: "is_published_numbered_archive_pdf",
    result: "boolean",
    provolatile: "s",
    prosecdef: true,
  });
  expect(functions[1]).toMatchObject({
    proname: "portal_numbered_archive_path",
    result: "text",
    provolatile: "i",
    prosecdef: false,
  });
  for (const table of tables) {
    const indexes = (
      await db.query<{
        name: string;
        valid: boolean;
        ready: boolean;
        expression: string;
        predicate: string;
      }>(
        `select c.relname name,i.indisvalid valid,i.indisready ready,
          pg_get_indexdef(i.indexrelid,1,false) expression,pg_get_expr(i.indpred,i.indrelid) predicate
         from pg_index i join pg_class c on c.oid=i.indexrelid
         where i.indrelid=$1::regclass and c.relname=any($2::text[]) order by c.relname`,
        [
          `public.${table}`,
          [`${table}_automatic_archive_path`, `${table}_reserved_archive_path`],
        ],
      )
    ).rows;
    expect(indexes).toEqual([
      {
        name: `${table}_automatic_archive_path`,
        valid: true,
        ready: true,
        expression: `portal_numbered_archive_path('${table}'::text, year, number)`,
        predicate:
          "((archive_path IS NULL) AND published AND (content_scope = 'legislative'::text))",
      },
      {
        name: `${table}_reserved_archive_path`,
        valid: true,
        ready: true,
        expression: "archive_path",
        predicate: "(archive_path IS NOT NULL)",
      },
    ]);
  }
});
