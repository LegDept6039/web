import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const migration = "202612280046_optional_document_sessions.sql";
const terms = {
  ancient: "10000000-0000-4000-8000-000000000001",
  historical: "10000000-0000-4000-8000-000000000002",
  past: "10000000-0000-4000-8000-000000000003",
  current: "10000000-0000-4000-8000-000000000004",
  future: "10000000-0000-4000-8000-000000000005",
};
const users = {
  superadmin: "00000000-0000-4000-8000-000000000001",
  staff: "00000000-0000-4000-8000-000000000002",
  viewer: "00000000-0000-4000-8000-000000000003",
  executive: "00000000-0000-4000-8000-000000000004",
};
const kinds = ["ordinances", "resolutions", "agenda", "minutes"] as const;
type Kind = (typeof kinds)[number];
let db: PGlite;
let office: string;
let executiveOffice: string;
let preserved: Awaited<ReturnType<typeof snapshot>>;
const committees = new Map<string, string>();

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

function termFor(date: string | null) {
  if (date && date < "1989-07-01") return terms.ancient;
  if (date && date < "2004-07-01") return terms.historical;
  if (date && date < "2025-07-01") return terms.past;
  return date && date < "2028-07-01" ? terms.current : terms.future;
}

async function document(
  kind: Kind,
  id: string,
  date: string | null,
  extra: Record<string, unknown> = {},
) {
  const numbered = kind === "ordinances" || kind === "resolutions";
  const table = numbered ? kind : "municipal_documents";
  const row = {
    id,
    title: `Document ${id}`,
    office_id: office,
    content_scope: "legislative",
    ...(numbered
      ? {
          number: id,
          date_approved: date,
          year: Number(date?.slice(0, 4) || 2026),
          author: "",
          status: "Approved",
          summary: "Complete body",
          approval_mode: "mass_motion",
          committee_id: committees.get(termFor(date)),
        }
      : {
          document_type: kind,
          date,
          description: "Complete body",
        }),
    ...extra,
  };
  return db.query(
    `insert into ${table}(${Object.keys(row).join(",")}) values(${Object.keys(
      row,
    )
      .map((_, i) => `$${i + 1}`)
      .join(
        ",",
      )}) returning id,session_id,term_id,${numbered ? "date_approved" : "date"}::text document_date`,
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
  executiveOffice = (
    await db.query<{ id: string }>(
      "select id from departments where department='executive' and active and archived_at is null order by id limit 1",
    )
  ).rows[0].id;
  for (const [name, id] of Object.entries(users))
    await db.query("insert into auth.users values($1,$2)", [
      id,
      `${name}@optional.test`,
    ]);
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [users.superadmin],
  );
  await as("superadmin", async () => {
    for (const [name, role, permission, assignedOffice] of [
      ["staff", "admin", "manager", office],
      ["viewer", "viewer", "viewer", office],
      ["executive", "admin", "manager", executiveOffice],
    ])
      await db.query("select manage_staff($1,$2,true,$3,$4::jsonb,false)", [
        users[name as keyof typeof users],
        role,
        name,
        JSON.stringify([
          { office_id: assignedOffice, permission_level: permission },
        ]),
      ]);
    for (const [id, name, start, end] of [
      [terms.ancient, "Earlier council", "1986-07-01", "1989-06-30"],
      [terms.historical, "Historical council", "2001-07-01", "2004-06-30"],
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
      ["sb-a", "SANGGUNIANG_BAYAN", terms.current],
      ["sb-b", "SANGGUNIANG_BAYAN", terms.current],
      ["sb-c", "SANGGUNIANG_BAYAN", terms.current],
      ["past-sb", "SANGGUNIANG_BAYAN", terms.past],
      ["vice", "MUNICIPAL_VICE_MAYOR", terms.current],
    ])
      await db.query(
        "insert into officials(id,name,role,description,branch,legislative_role,office_id,content_scope,term_id) values($1,$1,'Official','','legislative',$2,$3,'legislative',$4)",
        [id, role, office, term],
      );
    for (const [id, date] of [
      ["historical-single", "2003-11-16"],
      ["historical-regular", "2003-11-18"],
      ["historical-special", "2003-11-18"],
      ["modern-single", "2026-11-16"],
      ["modern-regular", "2026-11-18"],
      ["modern-special", "2026-11-18"],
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
    for (const kind of kinds)
      await document(kind, `preserved-${kind}`, "2026-11-16", {
        session_id: "modern-single",
        ...(kind === "ordinances" || kind === "resolutions"
          ? {
              archive_path: `${kind === "ordinances" ? "Ordinance" : "Resolution"}/2026/preserved.pdf`,
            }
          : { file_url: "/preserved.pdf" }),
      });
  });
  preserved = await snapshot();
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
});

test.afterAll(async () => await db.close());

test("046 preserves all content, links, files, timestamps, trigger identities, constraints and access", async () => {
  expect(await snapshot()).toEqual(preserved);
  await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
  expect(await snapshot()).toEqual(preserved);
  for (const name of [
    "portal_document_session_authors",
    "portal_term_assignment",
    "portal_legislative_relations",
    "protect_term_dates",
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

test("all four document types save without links on any covered date, regardless of available sessions", async () => {
  await as("staff", async () => {
    for (const kind of kinds)
      for (const date of [
        "1987-12-31",
        "2003-05-01",
        "2003-11-16",
        "2003-11-18",
        "2025-07-01",
        "2026-11-16",
        "2026-11-18",
        "2028-07-01",
      ]) {
        const result = await document(kind, `${kind}-${date}`, date);
        expect(result.rows[0]).toMatchObject({
          session_id: null,
          term_id: termFor(date),
          document_date: date,
        });
      }
  });
});

test("publication without a session preserves unassigned legacy peers during reordering", async () => {
  const legacy = (
    await db.query<{
      id: string;
      term_id: string | null;
      session_id: string | null;
    }>(
      "select id,term_id,session_id from ordinances where content_scope='legislative' and term_id is null and session_id is null order by id limit 1",
    )
  ).rows[0];
  expect(legacy).toBeTruthy();
  await as("staff", async () => {
    for (const kind of kinds) {
      const table =
        kind === "ordinances" || kind === "resolutions"
          ? kind
          : "municipal_documents";
      expect(
        (
          await document(kind, `${kind}-published`, "2026-11-16", {
            published: true,
            sort_order: 1,
          })
        ).rows[0],
      ).toMatchObject({ session_id: null, term_id: terms.current });
      expect(
        (
          await db.query(`select published from ${table} where id=$1`, [
            `${kind}-published`,
          ])
        ).rows,
      ).toEqual([{ published: true }]);
    }
    await db.query("update ordinances set updated_at=now() where id=$1", [
      legacy.id,
    ]);
    expect(
      (
        await db.query(
          "select id,term_id,session_id from ordinances where id=$1",
          [legacy.id],
        )
      ).rows,
    ).toEqual([legacy]);
  });
});

test("explicit links remain optional and must match the document date, office and term", async () => {
  await as("staff", async () => {
    for (const kind of kinds) {
      for (const session_id of [
        "historical-single",
        "modern-regular",
        "missing-session",
      ])
        await expect(
          document(kind, `${kind}-bad-${session_id}`, "2026-11-16", {
            session_id,
          }),
        ).rejects.toThrow("Session must match");
      expect(
        (
          await document(kind, `${kind}-selected`, "2026-11-18", {
            session_id: "modern-special",
          })
        ).rows[0],
      ).toMatchObject({ session_id: "modern-special", term_id: terms.current });
      const table =
        kind === "ordinances" || kind === "resolutions"
          ? kind
          : "municipal_documents";
      expect(
        (
          await db.query(
            `update ${table} set title=title||' edited' where id=$1 returning session_id`,
            [`preserved-${kind}`],
          )
        ).rows,
      ).toEqual([{ session_id: "modern-single" }]);
      expect(
        (
          await db.query(
            `update ${table} set session_id=null where id=$1 returning session_id`,
            [`${kind}-selected`],
          )
        ).rows,
      ).toEqual([{ session_id: null }]);
    }
  });
  // A forged historical reference can exist before stronger relationship guards;
  // future document saves must never adopt it even when the date matches.
  await db.exec("alter table sessions disable trigger user");
  await db.query(
    "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,term_id,sort_order) values('foreign-office','Foreign office','1','2026-11-16','Regular session','',array[]::text[],'/images/department-placeholder.svg',$1,'legislative',$2,(select coalesce(max(sort_order),0)+1 from sessions where office_id=$1 and published))",
    [executiveOffice, terms.current],
  );
  await db.query(
    "insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,term_id,sort_order) values('wrong-term','Wrong term','1','2026-11-16','Regular session','',array[]::text[],'/images/department-placeholder.svg',$1,'legislative',$2,(select coalesce(max(sort_order),0)+1 from sessions where office_id=$1 and published))",
    [office, terms.past],
  );
  await db.exec("alter table sessions enable trigger user");
  await as("staff", async () => {
    for (const kind of kinds)
      for (const session_id of ["foreign-office", "wrong-term"])
        await expect(
          document(kind, `${kind}-bad-${session_id}`, "2026-11-16", {
            session_id,
          }),
        ).rejects.toThrow("Session must match");
  });
});

test("authored and mass-motion documents keep all authorship and term checks without sessions", async () => {
  await as("staff", async () => {
    for (const kind of ["ordinances", "resolutions"] as const) {
      expect(
        (
          await document(kind, `${kind}-authored`, "2026-11-16", {
            approval_mode: "authored",
            author_id: "sb-a",
            co_author_id: "sb-b",
            co_author_2_id: "sb-c",
          })
        ).rows[0],
      ).toMatchObject({ session_id: null, term_id: terms.current });
      for (const override of [
        { approval_mode: "authored" },
        { approval_mode: "authored", author_id: "vice" },
        { approval_mode: "authored", author_id: "past-sb" },
        { approval_mode: "authored", author_id: "sb-a", co_author_id: "sb-a" },
        {
          approval_mode: "authored",
          author_id: "sb-a",
          co_author_2_id: "sb-c",
        },
        { approval_mode: "mass_motion", author_id: "sb-a" },
        { committee_id: committees.get(terms.past) },
      ])
        await expect(
          document(kind, `${kind}-invalid`, "2026-11-16", override),
        ).rejects.toThrow();
    }
    for (const kind of kinds) {
      await expect(
        document(kind, `${kind}-no-term`, "2021-01-01"),
      ).rejects.toThrow("No Legislative Term");
      await expect(document(kind, `${kind}-no-date`, null)).rejects.toThrow();
    }
  });
  await as("superadmin", async () => {
    await expect(
      db.exec(
        "update officials set legislative_role='MUNICIPAL_VICE_MAYOR' where id='sb-c'",
      ),
    ).rejects.toThrow("must remain a Sangguniang Bayan");
    await expect(
      db.query("update officials set term_id=$1 where id='sb-c'", [terms.past]),
    ).rejects.toThrow("referenced");
    await expect(
      db.query(
        "update officials set office_id=$1,content_scope='executive',branch='executive',term_id=null where id='sb-c'",
        [executiveOffice],
      ),
    ).rejects.toThrow();
    await expect(
      db.exec("delete from officials where id='sb-c'"),
    ).rejects.toThrow();
  });
});

test("unlinked agendas/minutes protect their term boundaries and follow date changes", async () => {
  await as("superadmin", async () => {
    for (const [kind, id, start, end, date, earlierEnd] of [
      [
        "agenda",
        "20000000-0000-4000-8000-000000000001",
        "2013-07-01",
        "2016-06-30",
        "2015-03-01",
        "2014-12-31",
      ],
      [
        "minutes",
        "20000000-0000-4000-8000-000000000002",
        "2016-07-01",
        "2019-06-30",
        "2018-03-01",
        "2017-12-31",
      ],
    ] as const) {
      await db.query(
        "insert into legislative_terms(id,name,start_date,end_date) values($1,$2,$3,$4)",
        [id, kind, start, end],
      );
      expect(
        (await document(kind, `${kind}-boundary`, date)).rows[0],
      ).toMatchObject({ session_id: null, term_id: id });
      await expect(
        db.query("update legislative_terms set end_date=$1 where id=$2", [
          earlierEnd,
          id,
        ]),
      ).rejects.toThrow("exclude linked records");
      expect(
        (
          await db.query(
            "update municipal_documents set date='2026-11-16' where id=$1 returning session_id,term_id",
            [`${kind}-boundary`],
          )
        ).rows,
      ).toEqual([{ session_id: null, term_id: terms.current }]);
    }
    await expect(
      db.exec("update sessions set date='2026-11-17' where id='modern-single'"),
    ).rejects.toThrow("session date is used");
    await expect(
      db.exec("delete from sessions where id='modern-single'"),
    ).rejects.toThrow();
  });
});

test("optional sessions grant no document access to viewers, Executive staff or anonymous users", async () => {
  for (const user of ["viewer", "executive", "anon"] as const)
    await as(user, async () => {
      for (const kind of kinds) {
        await expect(
          document(kind, `${kind}-${user}-forbidden`, "2026-11-16"),
        ).rejects.toThrow();
        const table =
          kind === "ordinances" || kind === "resolutions"
            ? kind
            : "municipal_documents";
        const update = db.query(
          `update ${table} set session_id=null where id=$1 returning id`,
          [`preserved-${kind}`],
        );
        if (user === "anon") await expect(update).rejects.toThrow();
        else await expect(update).resolves.toMatchObject({ rows: [] });
      }
    });
});
