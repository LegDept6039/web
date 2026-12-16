import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const seedPath = "supabase/imports/20261215_ordinances_2026_new.sql";
const manifestPath =
  "supabase/imports/20261215_ordinances_2026_new_manifest.json";
const lastMigration = "202612100042_automatic_numbered_archive_lookup.sql";
const user = "00000000-0000-4000-8000-000000000001";
const pastTerm = "10000000-0000-4000-8000-000000000016";
type SourceRow = {
  number: string;
  year: number;
  date_approved: string;
  title: string;
  summary: string;
  author_id: string;
  co_author_id: string;
  committee_id: string;
  session_id: string | null;
  office_id: string;
  term_id: string;
  resolved_author_name: string;
  resolved_co_author_name: string;
  resolved_committee_name: string;
  resolved_session_name: string | null;
  published: boolean;
  source_date_approved?: string;
};
type JsonRow = { id: string; row: Record<string, unknown> };
let db: PGlite;
let source: SourceRow[];
let original: Awaited<ReturnType<typeof snapshot>>;

function seedSql() {
  return readFileSync(seedPath, "utf8");
}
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
async function rows(table: string): Promise<JsonRow[]> {
  return (
    await db.query<JsonRow>(
      `select id::text id,to_jsonb(r) row from ${table} r order by id`,
    )
  ).rows;
}
async function snapshot() {
  const references: Record<string, unknown> = {};
  for (const table of [
    "officials",
    "committees",
    "committee_master",
    "sessions",
    "municipal_documents",
    "legislative_terms",
    "departments",
    "department_slug_aliases",
    "staff_accounts",
    "user_office_access",
    "storage.objects",
  ])
    references[table] = (
      await db.query(
        `select to_jsonb(r) row from ${table} r order by to_jsonb(r)::text`,
      )
    ).rows;
  return {
    ordinances: await rows("ordinances"),
    resolutions: await rows("resolutions"),
    references,
    audit: (
      await db.query<{ row: Record<string, unknown> }>(
        "select to_jsonb(r) row from audit_logs r order by id",
      )
    ).rows,
    triggers: (
      await db.query(
        "select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by relation,tgname",
      )
    ).rows,
  };
}
async function expectRollback(change: () => Promise<unknown>, error: RegExp) {
  const before = await snapshot();
  await db.exec("begin");
  try {
    await change();
    await expect(db.exec(seedSql())).rejects.toThrow(error);
  } finally {
    await db.exec("rollback");
  }
  expect(await snapshot()).toEqual(before);
}
async function insertSession(id: string, date: string, name: string) {
  await db.query(
    `insert into sessions(id,name,number,date,type,description,agenda,image,office_id,content_scope,sort_order)
     values($1,$2,$1,$3,'Regular session','Preserved session description',array[]::text[],
      '/images/department-placeholder.svg',$4,'legislative',
      (select coalesce(max(sort_order),0)+1 from sessions where published and office_id=$4 and content_scope='legislative'))`,
    [id, name, date, source[0].office_id],
  );
}

test.beforeAll(async () => {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  source = Array.isArray(manifest) ? manifest : manifest.rows;
  expect(source).toHaveLength(45);
  expect(source.every((row) => row.session_id && row.published)).toBe(true);
  expect(source.find((row) => row.number === "089")).toMatchObject({
    date_approved: "2026-07-27",
    source_date_approved: "2026-07-29",
    resolved_session_name: "53rd Regular Session",
    session_id: "c3a104db-e76c-4713-9a85-1f366e9f7cfe",
  });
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
    // Seed the real reviewed office identity through migration 007's normal
    // INSERT. The migration text and all application guards remain unchanged.
    if (file === "202610010007_single_legislative_access.sql")
      await db.exec(
        `alter table offices alter column id set default '${source[0].office_id}'::uuid`,
      );
    await db
      .exec(readFileSync(`supabase/migrations/${file}`, "utf8"))
      .catch((failure) => {
        throw new Error(`Fixture migration ${file}: ${failure.message}`);
      });
    if (file === "202610010007_single_legislative_access.sql")
      await db.exec(
        "alter table offices alter column id set default gen_random_uuid()",
      );
    if (file === "202610010005_legislative_modules.sql")
      await db.exec(readFileSync("supabase/seed.sql", "utf8"));
    if (file === "202611130018_transparency_access.sql") {
      await db.query(
        "insert into auth.users values($1,'ordinance-seed@test.local')",
        [user],
      );
      await db.query(
        "update staff_accounts set role='superadmin',active=true where user_id=$1",
        [user],
      );
      await asStaff(async () => {
        const officials = await rows("officials");
        for (const { id } of officials)
          await db.query("delete from officials where id=$1", [id]);
        const committees = await rows("committees");
        for (const { id } of committees)
          await db.query("delete from committees where id=$1", [id]);
        await db.exec(`update ordinances set number=case id
          when 'water-safety' then '001' when 'solid-waste' then '002'
          when 'local-enterprise' then '003' else number end`);
      });
    }
    if (file === "202611160019_legislative_terms.sql")
      await asStaff(async () => {
        await db.query(
          "insert into legislative_terms(id,name,start_date,end_date) values($1,'17th','2025-07-01','2028-06-30'),($2,'16th','2022-07-01','2025-06-30')",
          [source[0].term_id, pastTerm],
        );
        const officials = new Map<string, string>();
        for (const row of source) {
          officials.set(row.author_id, row.resolved_author_name);
          officials.set(row.co_author_id, row.resolved_co_author_name);
        }
        let position = 0;
        for (const [id, name] of officials)
          await db
            .query(
              `insert into officials(id,name,role,description,photo_url,branch,legislative_role,office_id,content_scope,term_id,published,sort_order)
             values($1,$2,'Sangguniang Bayan','Preserved biography','https://example.test/official.webp',
              'legislative','SANGGUNIANG_BAYAN',$3,'legislative',$4,true,$5)`,
              [id, name, source[0].office_id, source[0].term_id, ++position],
            )
            .catch((failure) => {
              throw new Error(`Fixture official ${name}: ${failure.message}`);
            });
      });
    if (file === "202611180020_committee_master.sql")
      await asStaff(async () => {
        const committees = new Map(
          source.map((row) => [row.committee_id, row]),
        );
        for (const row of committees.values()) {
          const master = (
            await db.query<{ id: string }>(
              "select id from committee_master where lower(regexp_replace(name,'[^A-Za-z0-9]','','g'))=lower(regexp_replace($1,'[^A-Za-z0-9]','','g'))",
              [row.resolved_committee_name],
            )
          ).rows;
          expect(master).toHaveLength(1);
          // The live catalog's tourism name has different casing/spacing.
          // Model that editable catalog value through its normal owner policy.
          await db.query("update committee_master set name=$1 where id=$2", [
            row.resolved_committee_name,
            master[0].id,
          ]);
          await db
            .query(
              `insert into committees(id,name,responsibility,chair,master_id,office_id,content_scope,term_id,published,sort_order)
             values($1,$2,'Preserved responsibilities','',
              $5,$3,'legislative',$4,true,
              (select coalesce(max(sort_order),0)+1 from committees where published and office_id=$3 and content_scope='legislative'))`,
              [
                row.committee_id,
                row.resolved_committee_name,
                row.office_id,
                row.term_id,
                master[0].id,
              ],
            )
            .catch((failure) => {
              throw new Error(
                `Fixture committee ${row.resolved_committee_name}: ${failure.message}`,
              );
            });
        }
      });
  }
  await asStaff(async () => {
    const sessions = new Map(source.map((row) => [row.session_id!, row]));
    for (const row of sessions.values()) {
      await insertSession(
        row.session_id!,
        row.date_approved,
        row.resolved_session_name!,
      );
    }
  });
  // The three old sample records intentionally keep their historical null
  // sessions. Do not invent additional dates to match workbook records.
  // This fixture-only pause prepares a preserved explicit PDF binding before
  // the import's baseline; all guards are restored before every test.
  await db.exec(
    "alter table ordinances disable trigger a_document_session_authors",
  );
  await asStaff(async () => {
    for (const id of ["water-safety", "solid-waste", "local-enterprise"]) {
      await db.query(
        `update ordinances set author_id=$1,co_author_id=$2,committee_id=$3,
         archive_path=case when id='water-safety' then 'Ordinance/2026/ON0012026.pdf' else null end where id=$4`,
        [
          source[0].author_id,
          source[0].co_author_id,
          source[0].committee_id,
          id,
        ],
      );
    }
  });
  await db.exec(
    "alter table ordinances enable trigger a_document_session_authors",
  );
  original = await snapshot();
});

test.afterAll(async () => await db?.close());

test("draft number aliases reserve leading-zero and own-year suffix identities", async () => {
  const target = source.find((row) => row.number === "099")!;
  for (const number of ["00099", "099-2026", "Ordinance No. 99-2026"])
    await expectRollback(
      () =>
        asStaff(() =>
          db.query(
            `insert into ordinances(id,number,title,date_approved,year,author,summary,status,
         author_id,co_author_id,committee_id,session_id,office_id,content_scope,published,sort_order)
         values('preserved-draft-conflict',$1,'A distinct existing draft',$2,2026,'','Do not overwrite','Approved',
          $3,$4,$5,$6,$7,'legislative',false,0)`,
            [
              number,
              target.date_approved,
              target.author_id,
              target.co_author_id,
              target.committee_id,
              target.session_id,
              target.office_id,
            ],
          ),
        ),
      /existing ordinance number.*differs/i,
    );
});

test("date matching uses existing sessions and failures roll back records, audits and guards", async () => {
  const dynamicDate = source.find((row) => row.number === "004")!;
  // January 19 is resolved in the current baseline but is not one of the two
  // pinned historical session references. Exercise both runtime branches in
  // isolated transactions without changing the reviewed source or SQL guards.
  for (const replacement of [null, "fixture-date-matched"]) {
    const beforeMatch = await snapshot();
    await db.exec("begin");
    try {
      await asStaff(() =>
        db.query("delete from sessions where id=$1", [dynamicDate.session_id]),
      );
      if (replacement)
        await asStaff(() =>
          insertSession(
            replacement,
            dynamicDate.date_approved,
            "Existing date-matched session",
          ),
        );
      const readBack = `select number,session_id,published,sort_order from ordinances where number in (${source.map((row) => `'${row.number}'`).join(",")}) order by number; rollback;`;
      const transientSql = seedSql().replace(/\bcommit;\s*$/i, readBack);
      expect(transientSql).not.toBe(seedSql());
      const result = await db.exec(transientSql);
      const saved = result
        .flatMap((entry) => entry.rows)
        .filter(
          (row) =>
            "session_id" in row && "published" in row && !("source_row" in row),
        );
      expect(saved).toHaveLength(45);
      for (const input of source) {
        const expectedSession =
          input.date_approved === dynamicDate.date_approved
            ? replacement
            : input.session_id;
        const row = saved.find((row) => row.number === input.number)!;
        expect(row).toMatchObject({
          session_id: expectedSession,
          published: Boolean(expectedSession),
        });
        if (!expectedSession) expect(row.sort_order).toBe(0);
      }
    } finally {
      await db.exec("rollback");
    }
    expect(await snapshot()).toEqual(beforeMatch);
  }
  const knownSession = source.find((row) => row.session_id)!;
  await expectRollback(
    () =>
      asStaff(() =>
        insertSession(
          "fixture-ambiguous-session",
          knownSession.date_approved,
          "A second session on the same date",
        ),
      ),
    /session|ambiguous/i,
  );
  await expectRollback(
    () =>
      asStaff(() =>
        db.query(
          "update officials set name='Changed reviewed author' where id=$1",
          [source[0].author_id],
        ),
      ),
    /reference|author|official/i,
  );
  await expectRollback(async () => {
    await asStaff(() =>
      db.query("delete from sessions where id=$1", [dynamicDate.session_id]),
    );
    const lastDraft = source
      .filter((row) => row.date_approved === dynamicDate.date_approved)
      .at(-1)!;
    await db.exec(
      `alter table ordinances add constraint test_late_ordinance_failure check(number<>'${lastDraft.number}') not valid`,
    );
  }, /test_late_ordinance_failure/);
});

test("adds 45 published records with approved dates and sessions once while preserving history", async () => {
  // Pasting through a Windows editor must preserve the workbook's exact LF
  // title strings; the reviewed SQL uses explicit E-string escapes for them.
  await db.exec(seedSql().replace(/\r?\n/g, "\r\n"));
  const after = await snapshot();
  const added = after.ordinances.filter(
    (row) => !original.ordinances.some((prior) => prior.id === row.id),
  );
  expect(added).toHaveLength(45);
  expect(added.filter((row) => row.row.published)).toHaveLength(45);
  expect(added.filter((row) => !row.row.published)).toHaveLength(0);
  const previousPosition = Math.max(
    0,
    ...original.ordinances
      .filter(
        (row) => row.row.published && row.row.office_id === source[0].office_id,
      )
      .map((row) => Number(row.row.sort_order)),
  );
  expect(
    added
      .filter((row) => row.row.published)
      .map((row) => Number(row.row.sort_order))
      .sort((a, b) => a - b),
  ).toEqual(
    Array.from({ length: 45 }, (_, index) => previousPosition + index + 1),
  );
  for (const prior of original.ordinances)
    expect(after.ordinances.find((row) => row.id === prior.id)).toEqual(prior);
  for (const input of source) {
    const saved = added.find((row) => row.row.number === input.number)!;
    expect(saved.row).toMatchObject({
      number: input.number,
      year: input.year,
      title: input.title,
      summary: input.summary,
      date_approved: input.date_approved,
      office_id: input.office_id,
      term_id: input.term_id,
      author_id: input.author_id,
      co_author_id: input.co_author_id,
      committee_id: input.committee_id,
      session_id: input.session_id,
      approval_mode: "authored",
      status: "Approved",
      published: true,
      is_sample: false,
      pdf_url: null,
      archive_path: null,
    });
  }
  expect(added.find((row) => row.row.number === "089")!.row).toMatchObject({
    date_approved: "2026-07-27",
    session_id: "c3a104db-e76c-4713-9a85-1f366e9f7cfe",
    published: true,
  });
  expect(after.resolutions).toEqual(original.resolutions);
  expect(after.references).toEqual(original.references);
  expect(after.triggers).toEqual(original.triggers);
  expect(after.audit.slice(0, original.audit.length)).toEqual(original.audit);
  expect(after.audit).toHaveLength(original.audit.length + 45);
  for (const { row } of after.audit.slice(original.audit.length))
    expect(row).toMatchObject({
      action: "insert",
      entity_type: "ordinances",
      office_id: source[0].office_id,
    });
  await db.exec(seedSql());
  expect(await snapshot()).toEqual(after);
  const retainedDraft = added.find((row) => row.row.number === "004")!;
  // Model a pending draft retained from an earlier run. Even with a matching
  // session now available, a seed rerun must preserve it for CMS review.
  await expectRollback(async () => {
    await db.exec(
      "alter table ordinances disable trigger a_document_session_authors",
    );
    await asStaff(() =>
      db.query(
        "update ordinances set published=false,session_id=null where id=$1",
        [retainedDraft.id],
      ),
    );
    await db.exec(
      "set constraints all immediate;alter table ordinances enable trigger a_document_session_authors",
    );
  }, /existing ordinance number.*differs/i);
});
