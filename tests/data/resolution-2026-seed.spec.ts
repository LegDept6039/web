import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const seedPath = "supabase/imports/20261216_resolutions_2026_new.sql";
const manifestPath =
  "supabase/imports/20261216_resolutions_2026_new_manifest.json";
const lastMigration = "202612100042_automatic_numbered_archive_lookup.sql";
const user = "00000000-0000-4000-8000-000000000001";
const pastTerm = "10000000-0000-4000-8000-000000000016";
type SourceRow = {
  source_row: number;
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
  expect(source).toHaveLength(79);
  expect(source.every((row) => !["063", "101"].includes(row.number))).toBe(
    true,
  );
  expect(source.filter((row) => row.number === "129")).toHaveLength(1);
  expect(source.find((row) => row.number === "129")).toMatchObject({
    source_row: 125,
  });
  expect(source.find((row) => row.number === "129")!.title).toContain("SIBAGO");
  expect(
    source.every((row) => row.source_row !== 107 && row.number !== "109"),
  ).toBe(true);
  expect(source.every((row) => row.session_id && row.published)).toBe(true);
  expect(source.some((row) => row.title.includes("\n"))).toBe(true);
  expect(source.find((row) => row.number === "071")!.co_author_id).toBe(
    "9aa9da00-088b-4889-9979-c3f13616e1d7",
  );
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
        "insert into auth.users values($1,'resolution-seed@test.local')",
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
        await db.exec(`update resolutions set number=case id
          when 'health-outreach' then '9001' when 'youth-development' then '9002'
          else number end`);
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
  // Model preserved history with explicit attachment bindings and legacy null
  // sessions. Fixture-only pauses occur before the baseline, and every import
  // runs against the real restored 001-042 guards.
  for (const table of ["ordinances", "resolutions"])
    await db.exec(
      `alter table ${table} disable trigger a_document_session_authors`,
    );
  await asStaff(async () => {
    for (const [table, id, archive] of [
      ["ordinances", "water-safety", "Ordinance/2026/ON0012026.pdf"],
      ["resolutions", "health-outreach", "Resolution/2026/RN90012026.pdf"],
    ])
      await db.query(
        `update ${table} set author_id=$1,co_author_id=$2,committee_id=$3,
         archive_path=$4,pdf_url=null where id=$5`,
        [
          source[0].author_id,
          source[0].co_author_id,
          source[0].committee_id,
          archive,
          id,
        ],
      );
    // Keep a separately numbered public-market record in preserved history.
    // Its identity must never be imported again as the rejected wrong 129.
    await db.query(
      `insert into resolutions(id,number,title,date_approved,year,author,summary,status,
      author_id,co_author_id,committee_id,office_id,content_scope,published,sort_order,archive_path)
      values('prior-market-109','109','Preserved June 22 public-market assistance','2026-06-22',2026,'',
       'Preserved original summary','Adopted',$1,$2,$3,$4,'legislative',true,
       (select coalesce(max(sort_order),0)+1 from resolutions where published and office_id=$4 and content_scope='legislative'),
       'Resolution/2026/RN1092026.pdf')`,
      [
        source[0].author_id,
        source[0].co_author_id,
        source[0].committee_id,
        source[0].office_id,
      ],
    );
  });
  await db.exec("set constraints all immediate");
  for (const table of ["ordinances", "resolutions"])
    await db.exec(
      `alter table ${table} enable trigger a_document_session_authors`,
    );
  original = await snapshot();
});

test.afterAll(async () => await db?.close());

test("rejects staff JWTs, draft identity aliases and changed or ambiguous references", async () => {
  const target = source.find((row) => row.number === "129")!;
  for (const number of ["00129", "129-2026", "Resolution No. 129-2026"])
    await expectRollback(
      () =>
        asStaff(() =>
          db.query(
            `insert into resolutions(id,number,title,date_approved,year,author,summary,status,
         author_id,co_author_id,committee_id,session_id,office_id,content_scope,published,sort_order)
         values('preserved-draft-conflict',$1,'A distinct existing draft',$2,2026,'','Do not overwrite','Adopted',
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
      /existing resolution number.*differs/i,
    );
  await expectRollback(
    () =>
      db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]),
    /SQL Editor|owner|JWT/i,
  );
  for (const role of ["anon", "authenticated", "service_role"])
    await expectRollback(
      () => db.exec(`set local role ${role}`),
      /SQL Editor|owner|JWT/i,
    );
  await expectRollback(
    () =>
      asStaff(() =>
        db.query(
          "update officials set name='Changed reviewed official' where id=$1",
          [source[0].author_id],
        ),
      ),
    /reference|author|official/i,
  );
  await expectRollback(
    () =>
      asStaff(() =>
        insertSession(
          "ambiguous-date",
          source[0].date_approved,
          "Second existing session",
        ),
      ),
    /session|ambiguous/i,
  );
  await expectRollback(
    () =>
      asStaff(() =>
        db.query(
          "update sessions set name='Changed reviewed session' where id=$1",
          [source[0].session_id],
        ),
      ),
    /session/i,
  );
  await expectRollback(
    () =>
      asStaff(() =>
        db.query("delete from sessions where id=$1", [source[0].session_id]),
      ),
    /session/i,
  );
  await expectRollback(
    () => db.exec("alter table resolutions disable trigger content_owner"),
    /trigger|guard/i,
  );
});

test("insert and postcheck failures roll back records, audits and restored guards", async () => {
  const last = source.at(-1)!;
  await expectRollback(
    () =>
      db.exec(
        `alter table resolutions add constraint test_late_resolution_failure check(number<>'${last.number}') not valid`,
      ),
    /test_late_resolution_failure/,
  );
  // A broken audit sink is detected by the import's final postcheck after the
  // ordering guard has already been restored. The entire transaction must undo
  // new rows as well as guard changes, even at that late stage.
  await expectRollback(
    () =>
      db.exec(`create function pg_temp.suppress_test_resolution_audit() returns trigger language plpgsql as $$
      begin
       if new.entity_type='resolutions' and new.action='insert' then return null; end if;
       return new;
      end $$;
      create trigger suppress_test_resolution_audit before insert on audit_logs
      for each row execute function pg_temp.suppress_test_resolution_audit()`),
    /audit/i,
  );
});

test("inserts 79 reviewed published resolutions exactly once and preserves history", async () => {
  // Windows/browser CRLF pasting must not alter the workbook's exact LF titles.
  await db.exec(seedSql().replace(/\r?\n/g, "\r\n"));
  const after = await snapshot();
  const added = after.resolutions.filter(
    (row) => !original.resolutions.some((prior) => prior.id === row.id),
  );
  expect(added).toHaveLength(79);
  expect(added.every((row) => row.row.published)).toBe(true);
  expect(
    added.some((row) => ["063", "101"].includes(String(row.row.number))),
  ).toBe(false);
  expect(added.filter((row) => row.row.number === "129")).toHaveLength(1);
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
  const previousPosition = Math.max(
    0,
    ...original.resolutions
      .filter(
        (row) => row.row.published && row.row.office_id === source[0].office_id,
      )
      .map((row) => Number(row.row.sort_order)),
  );
  expect(
    added.map((row) => Number(row.row.sort_order)).sort((a, b) => a - b),
  ).toEqual(
    Array.from({ length: 79 }, (_, index) => previousPosition + index + 1),
  );
  for (const prior of original.resolutions)
    expect(after.resolutions.find((row) => row.id === prior.id)).toEqual(prior);
  expect(after.ordinances).toEqual(original.ordinances);
  expect(after.references).toEqual(original.references);
  expect(after.triggers).toEqual(original.triggers);
  expect(after.audit.slice(0, original.audit.length)).toEqual(original.audit);
  expect(after.audit).toHaveLength(original.audit.length + 79);
  for (const { row } of after.audit.slice(original.audit.length))
    expect(row).toMatchObject({
      action: "insert",
      entity_type: "resolutions",
      office_id: source[0].office_id,
      user_id: null,
    });
  await db.exec(seedSql());
  expect(await snapshot()).toEqual(after);
  mkdirSync("outputs/resolution-review-20261216", { recursive: true });
  writeFileSync(
    "outputs/resolution-review-20261216/pglite-verification.json",
    JSON.stringify(
      {
        passed: true,
        hostedWrites: false,
        migrations: "001-042",
        seedSha256: createHash("sha256")
          .update(readFileSync(seedPath))
          .digest("hex"),
        manifestSha256: createHash("sha256")
          .update(readFileSync(manifestPath))
          .digest("hex"),
        readyRecords: 79,
        published: 79,
        drafts: 0,
        verifiedAt: new Date().toISOString(),
        checks: [
          "Exact approved roster, dates, sessions, authors and committees",
          "Exact LF title and summary bytes survive Windows CRLF SQL paste",
          "Wrong public-market 129 omitted; correct Sibago 129 retained; 063/101 held",
          "Old resolutions, ordinances, reference rows, PDF bindings, timestamps and ordering unchanged",
          "79 insert audits and contiguous appended positions",
          "Exact rerun reuses every inserted record without changes",
          "Draft leading-zero, own-year suffix and Resolution No. aliases reserve identities",
          "Staff JWT and missing, renamed or ambiguous references abort",
          "Late insert failure and final audit postcheck failure restore data, audits and trigger states",
        ],
      },
      null,
      2,
    ) + "\n",
  );
});
