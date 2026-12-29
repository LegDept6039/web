import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

test.describe.configure({ mode: "serial" });
const sqlPath = "supabase/imports/20261229_documents_2004_2010.sql";
const manifestPath =
  "supabase/imports/20261229_documents_2004_2010_manifest.json";
type DocumentRow = {
  source_row: number;
  document_id: string;
  collection: "ordinances" | "resolutions";
  number: string;
  year: number;
  date_approved: string;
  title: string;
  term_id: string;
  author_id: string | null;
  co_author_id: null;
  co_author_2_id: null;
  committee_id: string;
  session_id: null;
  approval_mode: "authored" | "mass_motion";
};
type SourceRow = {
  source_row: number;
  title_sha256: string;
  title_lf_count: number;
  date_approved: string;
  year: number;
  collection: string;
  number: string;
  approval_mode: string;
  approved_author_name: string;
  committee_name: string;
  term_id: string;
  author_id: string | null;
  committee_id: string;
};
type JsonRow = { id: string; row: Record<string, unknown> };
const fixture = JSON.parse(
  readFileSync("tests/fixtures/documents-2004-2010-import.json", "utf8"),
) as {
  office_id: string;
  source_sha256: string;
  terms: Record<string, unknown>[];
  officials: Record<string, unknown>[];
  committees: Record<string, unknown>[];
  session: Record<string, unknown>;
  documents: Record<string, unknown>[];
  source: SourceRow[];
};
let manifest: {
  office_id: string;
  source_sha256: string;
  records: DocumentRow[];
  excluded_records: DocumentRow[];
  references: { kind: string; id: string; name: string; term_id: string }[];
  counts: {
    ready_records: number;
    collections: Record<string, number>;
    years_and_collections: Record<string, number>;
    approval_modes: Record<string, number>;
  };
};
const staff = "00000000-0000-4000-8000-000000000001";
let db: PGlite;
let beforeImport: Record<string, unknown>;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const nameIdentity = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^hon[.]?\s*/, "")
    .replace(/[\s.]+/g, "");

function sql() {
  return readFileSync(sqlPath, "utf8");
}
function sqlWithTimingMarkers(importSql: string) {
  let checkpoint = 0;
  const marker = (phase: string) =>
    `select '${checkpoint++}/${phase}' import_timing_phase,extract(epoch from clock_timestamp())*1000 import_timing_ms;`;
  return importSql
    .replace(/^begin;$/m, `begin;\n${marker("start")}`)
    .replace(
      /^(insert into public\.(?:ordinances|resolutions)\(|set constraints all immediate;|alter table public\.ordinances enable trigger z_reorder;|commit;)/gm,
      (statement) => `${marker(statement)}\n${statement}`,
    );
}
async function insert(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await db.query(
    `insert into public.${table}(${columns.join(",")}) values(${columns.map((_, i) => `$${i + 1}`).join(",")})`,
    columns.map((column) => row[column]),
  );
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
    await db.query(`select tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition
      from pg_trigger where not tgisinternal order by relation,tgname`)
  ).rows;
  result.functions = (
    await db.query(`select p.oid::regprocedure::text identity,pg_get_functiondef(p.oid) definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.prorettype='trigger'::regtype order by identity`)
  ).rows;
  result.policies = (
    await db.query(
      "select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname",
    )
  ).rows;
  result.storage = (await db.query("select * from storage.objects")).rows;
  return result;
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
async function rejectsAtomically(
  change: () => Promise<unknown>,
  error?: RegExp,
  importSql = sql(),
) {
  const before = await snapshot();
  await db.exec("begin");
  try {
    await change();
    await expect(db.exec(importSql)).rejects.toThrow(error);
  } finally {
    await db.exec("rollback");
  }
  expect(await snapshot()).toEqual(before);
}
async function conflictingIdentity(otherOffice = false, letterSuffix = false) {
  const seed = manifest.records.find(
    (row) =>
      row.collection === "resolutions" &&
      (!letterSuffix || /[A-Z]$/.test(row.number)),
  )!;
  const other = otherOffice
    ? (
        await db.query<{ id: string }>(
          "select id::text from departments where department='legislative' and archived_at is not null limit 1",
        )
      ).rows[0].id
    : fixture.office_id;
  await db.exec("alter table resolutions disable trigger z_reorder");
  if (otherOffice)
    await db.exec("alter table resolutions disable trigger content_owner");
  await insert("resolutions", {
    id: "conflicting-historical-draft",
    number: `Resolution No. ${seed.number.toLowerCase().padStart(6, "0")}-${seed.year}`,
    year: seed.year,
    date_approved: seed.date_approved,
    title: "Existing draft with a conflicting numeric identity",
    summary: "Preserve existing draft content.",
    author: "",
    co_author: null,
    status: "Approved",
    approval_mode: "mass_motion",
    office_id: other,
    content_scope: "legislative",
    term_id: seed.term_id,
    published: false,
    sort_order: 0,
  });
  await db.exec(
    "set constraints all immediate;alter table resolutions enable trigger z_reorder",
  );
  if (otherOffice)
    await db.exec("alter table resolutions enable trigger content_owner");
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
    .filter(
      (file) =>
        file.endsWith(".sql") &&
        file <= "202612280047_official_service_years.sql",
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
    "insert into auth.users values($1,'historical-documents@test.local')",
    [staff],
  );
  await db.query(
    "update staff_accounts set role='superadmin',active=true where user_id=$1",
    [staff],
  );
  // Suspending user triggers is limited to loading a realistic, sanitized test
  // database. The complete import runs with all current production guards on.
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
  const identity = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const committee of fixture.committees) {
    const master = masters.find(
      (row) => identity(row.name) === identity(String(committee.name)),
    );
    expect(master, String(committee.name)).toBeDefined();
    await insert("committees", { ...committee, master_id: master!.id });
  }
  await insert("sessions", fixture.session);
  for (const document of fixture.documents) {
    const { collection, ...content } = document;
    await insert(String(collection), content);
  }
  await db.exec(
    "insert into storage.objects values('municipal-media','officials/preserved/profile.webp')",
  );
  for (const table of tables)
    await db.exec(`alter table public.${table} enable trigger user`);
  beforeImport = await snapshot();
});

test.afterAll(async () => await db?.close());

test("accounts for every source row and pins literal titles, letter suffixes, authors and date-based terms", () => {
  expect(manifest.source_sha256).toBe(fixture.source_sha256);
  expect(manifest.office_id).toBe(fixture.office_id);
  expect(manifest.records.length).toBe(manifest.counts.ready_records);
  expect(manifest.records).toHaveLength(1013);
  expect(manifest.excluded_records).toEqual([]);
  expect(manifest.counts.collections).toEqual({
    resolutions: 988,
    ordinances: 25,
  });
  expect(manifest.counts.approval_modes).toEqual({
    authored: 748,
    mass_motion: 265,
  });
  const importSql = sql();
  const batches = Array.from(
    importSql.matchAll(
      /where s\.collection='(ordinances|resolutions)' and not s\.existing\s+and s\.source_row between (\d+) and (\d+) order by s\.source_row;/g,
    ),
    ([, collection, start, end]) => ({
      collection,
      start: Number(start),
      end: Number(end),
    }),
  );
  expect(batches).toHaveLength(11);
  expect(importSql.indexOf("set constraints all immediate;")).toBeLessThan(
    importSql.indexOf("insert into public.ordinances("),
  );
  for (const batch of batches) {
    const included = fixture.source.filter(
      (source) =>
        source.collection === batch.collection &&
        source.source_row >= batch.start &&
        source.source_row <= batch.end,
    );
    expect(included.length).toBeGreaterThan(0);
    expect(included.length).toBeLessThanOrEqual(100);
  }
  for (const source of fixture.source)
    expect(
      batches.filter(
        (batch) =>
          source.collection === batch.collection &&
          source.source_row >= batch.start &&
          source.source_row <= batch.end,
      ),
    ).toHaveLength(1);
  for (const [sourceRow, number, year, collection] of [
    [72, "072A", 2004, "resolutions"],
    [73, "072B", 2004, "resolutions"],
    [74, "073A", 2004, "resolutions"],
    [75, "073B", 2004, "resolutions"],
    [412, "121A", 2006, "resolutions"],
    [495, "042B", 2007, "resolutions"],
    [502, "048B", 2007, "resolutions"],
    [647, "023A", 2008, "resolutions"],
    [651, "027A", 2008, "resolutions"],
    [661, "037A", 2008, "resolutions"],
    [670, "045A", 2008, "resolutions"],
    [758, "132A", 2008, "resolutions"],
    [759, "132B", 2008, "resolutions"],
    [889, "082A", 2009, "ordinances"],
  ] as const) {
    const row = manifest.records.find(
      (record) => record.source_row === sourceRow,
    )!;
    expect(row).toMatchObject({
      collection,
      number,
      year,
    });
    expect(typeof row.number).toBe("string");
  }
  expect(
    manifest.records.filter((row) => /[A-Z]$/.test(row.number)),
  ).toHaveLength(14);
  expect(manifest.records.find((row) => row.source_row === 149)).toMatchObject({
    collection: "resolutions",
    number: "015",
    year: 2005,
    date_approved: "2005-01-03",
  });
  expect(manifest.records.find((row) => row.source_row === 826)).toMatchObject({
    collection: "resolutions",
    number: "058",
    year: 2009,
    date_approved: "2009-07-15",
  });
  expect(
    manifest.records.find((row) => row.source_row === 889)!.title,
  ).toContain("082-2009");
  expect(
    Object.fromEntries(
      fixture.terms
        .map(
          (term) =>
            [
              String(term.id),
              manifest.records.filter((row) => row.term_id === term.id).length,
            ] as const,
        )
        .filter(([, count]) => count > 0),
    ),
  ).toEqual({
    "d722f40e-ccb2-4be2-9dd9-ce44f7642ede": 26,
    "e5bdc3ac-64cf-443f-9252-bc08ad0eca25": 472,
    "1ffb88b9-140e-46f2-8b53-2597f8a19119": 419,
    "ec1048ef-211c-4886-b56a-765057006667": 96,
  });
  const all = [...manifest.records, ...manifest.excluded_records];
  expect(all).toHaveLength(fixture.source.length);
  expect(all.map((row) => row.source_row).sort((a, b) => a - b)).toEqual(
    fixture.source.map((row) => row.source_row).sort((a, b) => a - b),
  );
  expect(new Set(all.map((row) => row.document_id)).size).toBe(all.length);
  for (const row of all) {
    const source = fixture.source.find(
      (item) => item.source_row === row.source_row,
    )!;
    expect(hash(row.title), `source row ${row.source_row}`).toBe(
      source.title_sha256,
    );
    expect(row.title.split("\n").length - 1).toBe(source.title_lf_count);
    expect(row).toMatchObject({
      number: source.number,
      collection: source.collection,
      year: source.year,
      date_approved: source.date_approved,
      approval_mode: source.approval_mode,
      term_id: source.term_id,
      author_id: source.author_id,
      committee_id: source.committee_id,
    });
    const term = fixture.terms.find(
      (term) =>
        String(term.start_date) <= row.date_approved &&
        String(term.end_date) >= row.date_approved,
    )!;
    expect(row.term_id).toBe(term.id);
    const committee = fixture.committees.find(
      (item) => item.id === row.committee_id,
    )!;
    const committeeIdentity = (value: string) =>
      value
        .toLowerCase()
        .replaceAll("&", "and")
        .replace(/[^a-z0-9]/g, "");
    expect(committeeIdentity(String(committee.name))).toBe(
      committeeIdentity(source.committee_name),
    );
    expect(committee.term_id).toBe(row.term_id);
    if (row.approval_mode === "authored") {
      const author = fixture.officials.find(
        (official) => official.id === row.author_id,
      )!;
      expect(nameIdentity(String(author.name))).toBe(
        nameIdentity(source.approved_author_name),
      );
      expect(author.term_id).toBe(row.term_id);
      expect(String(author.name)).not.toMatch(/\([0-9]{4}/);
    } else expect(row.author_id).toBeNull();
    expect(row.co_author_id).toBeNull();
    expect(row.co_author_2_id).toBeNull();
    expect(row.session_id).toBeNull();
  }
});

test("rejects staff credentials, reference drift and disabled document guards atomically", async () => {
  await rejectsAtomically(
    () =>
      db.query("select set_config('request.jwt.claim.sub',$1,false)", [staff]),
    /owner|JWT/i,
  );
  await rejectsAtomically(() => db.exec("set role service_role"), /owner|JWT/i);
  const author = manifest.references.find((row) => row.kind === "official")!;
  await rejectsAtomically(() =>
    asStaff(() =>
      db.query(
        "update officials set name='Changed historical author' where id=$1",
        [author.id],
      ),
    ),
  );
  await rejectsAtomically(() =>
    db.exec(
      "alter table resolutions disable trigger a_document_session_authors",
    ),
  );
  await rejectsAtomically(() =>
    db.exec("alter table ordinances disable trigger content_audit"),
  );
  const seed = manifest.records.find((row) => row.author_id)!;
  const original = sql();
  const literal = original
    .split("\n")
    .find((line) =>
      line.startsWith(` (${seed.source_row},E'${seed.collection}',`),
    )!;
  const changedNumber = literal.replace(
    `,E'${seed.number}',${seed.year},`,
    `,E'999',${seed.year},`,
  );
  expect(changedNumber).not.toBe(literal);
  await rejectsAtomically(
    async () => {},
    /approved historical document roster/i,
    original.replace(literal, changedNumber),
  );
  const otherAuthor = manifest.references.find(
    (row) =>
      row.kind === "official" &&
      row.term_id === seed.term_id &&
      row.id !== seed.author_id,
  )!;
  const changedAuthor = literal.replace(
    `E'${seed.author_id}'`,
    `E'${otherAuthor.id}'`,
  );
  expect(changedAuthor).not.toBe(literal);
  await rejectsAtomically(
    async () => {},
    /approved historical document roster/i,
    original.replace(literal, changedAuthor),
  );
});

test("detects numeric aliases in drafts and other Legislative offices instead of overwriting or silently skipping", async () => {
  await rejectsAtomically(() => conflictingIdentity());
  await rejectsAtomically(() => conflictingIdentity(true));
  await rejectsAtomically(() => conflictingIdentity(false, true));
});

test("a failure after a completed resolution batch rolls back both collections, audit entries and trigger states", async () => {
  await rejectsAtomically(async () => {
    const definition = (
      await db.query<{ definition: string }>(
        "select pg_get_functiondef('public.portal_audit()'::regprocedure) definition",
      )
    ).rows[0].definition;
    await db.exec(
      definition.replace(
        /\bbegin\b/i,
        `begin
      if TG_TABLE_NAME='resolutions' and TG_OP='INSERT' and new.year between 2004 and 2010 then
       if (select count(*) from public.ordinances where year between 2004 and 2010)<>25 then
        raise exception 'Expected all 25 ordinances before injected failure';
       end if;
       perform set_config('test.historical_resolution_inserts',
        (coalesce(nullif(current_setting('test.historical_resolution_inserts',true),''),'0')::integer+1)::text,true);
       if current_setting('test.historical_resolution_inserts',true)::integer=102 then
        raise exception 'Injected failure after 25 ordinances, a completed 100-resolution batch and an earlier second-batch insert';
       end if;
      end if;`,
      ),
    );
  }, /Injected failure after 25 ordinances, a completed 100-resolution batch and an earlier second-batch insert/);
});

test("imports every approved source identity without sessions and preserves existing documents, references, files and publication order", async () => {
  const timingStart = performance.now();
  const timings: Record<string, number> = {};
  const initialDocuments = {
    ordinances: await rows("ordinances"),
    resolutions: await rows("resolutions"),
  };
  const auditStart = (
    await db.query<{ id: number }>(
      "select coalesce(max(id),0)::integer id from audit_logs",
    )
  ).rows[0].id;
  const sqlStart = performance.now();
  const importSql = sql();
  const result = await db.exec(
    process.env.HISTORICAL_IMPORT_SQL_TIMING === "1"
      ? sqlWithTimingMarkers(importSql)
      : importSql,
  );
  timings.sql_execution_ms = Math.round(performance.now() - sqlStart);
  const sqlTimings = result
    .flatMap((part) => part.rows)
    .filter((row) => row.import_timing_phase !== undefined)
    .map((row) => ({
      phase: String(row.import_timing_phase),
      time: Number(row.import_timing_ms),
    }));
  for (let index = 0; index < sqlTimings.length - 1; index++)
    timings[`sql_${sqlTimings[index].phase}_ms`] = Math.round(
      sqlTimings[index + 1].time - sqlTimings[index].time,
    );
  expect(
    result
      .flatMap((part) => part.rows)
      .some((row) => row.verification === "CHECKS_PASSED"),
  ).toBe(true);
  for (const collection of ["ordinances", "resolutions"] as const) {
    const collectionStart = performance.now();
    const saved = await rows(collection);
    timings[`${collection}_read_ms`] = Math.round(
      performance.now() - collectionStart,
    );
    const assertionsStart = performance.now();
    const expected = manifest.records.filter(
      (row) => row.collection === collection,
    );
    expect(saved).toHaveLength(
      initialDocuments[collection].length + expected.length,
    );
    for (const before of initialDocuments[collection])
      expect(saved.find((row) => row.id === before.id)).toEqual(before);
    for (const seed of expected) {
      const record = saved.find((row) => row.id === seed.document_id)!.row;
      const source = fixture.source.find(
        (row) => row.source_row === seed.source_row,
      )!;
      expect(hash(String(record.title))).toBe(source.title_sha256);
      expect(String(record.title).split("\n").length - 1).toBe(
        source.title_lf_count,
      );
      expect(record).toMatchObject({
        number: seed.number,
        year: seed.year,
        date_approved: seed.date_approved,
        title: seed.title,
        summary: seed.title,
        author: "",
        co_author: null,
        author_id: seed.author_id,
        co_author_id: null,
        co_author_2_id: null,
        term_id: seed.term_id,
        committee_id: seed.committee_id,
        session_id: null,
        approval_mode: seed.approval_mode,
        office_id: fixture.office_id,
        content_scope: "legislative",
        published: true,
        is_sample: false,
        status: "Approved",
        pdf_url: null,
        archive_path: null,
        created_by: null,
      });
    }
    expect(
      expected
        .map((seed) =>
          Number(
            saved.find((row) => row.id === seed.document_id)!.row.sort_order,
          ),
        )
        .sort((a, b) => a - b),
    ).toEqual(
      Array.from(
        { length: expected.length },
        (_, index) =>
          index +
          Math.max(
            ...initialDocuments[collection].map((document) =>
              Number(document.row.sort_order),
            ),
          ) +
          1,
      ),
    );
    for (const held of manifest.excluded_records.filter(
      (row) => row.collection === collection,
    ))
      expect(saved.some((row) => row.id === held.document_id)).toBe(false);
    timings[`${collection}_assertions_ms`] = Math.round(
      performance.now() - assertionsStart,
    );
  }
  const groups = (
    await db.query<{
      collection: string;
      year: number;
      count: number;
    }>(`select 'ordinances' collection,year,count(*)::integer count from ordinances where year between 2004 and 2010 group by year
    union all select 'resolutions',year,count(*)::integer from resolutions where year between 2004 and 2010 group by year`)
  ).rows;
  expect(
    Object.fromEntries(
      groups.map((row) => [`${row.year}/${row.collection}`, row.count]),
    ),
  ).toEqual(manifest.counts.years_and_collections);
  const after = await snapshot();
  for (const key of Object.keys(beforeImport))
    if (!["ordinances", "resolutions", "audit_logs"].includes(key))
      expect(after[key], key).toEqual(beforeImport[key]);
  const audit = (
    await db.query<{
      entity_type: string;
      action: string;
      user_id: string | null;
      office_id: string;
    }>(
      "select entity_type,action,user_id,office_id from audit_logs where id>$1 and entity_type in ('ordinances','resolutions')",
      [auditStart],
    )
  ).rows;
  expect(audit).toHaveLength(manifest.records.length);
  expect(
    audit.every(
      (row) =>
        row.action === "insert" &&
        row.user_id === null &&
        row.office_id === fixture.office_id,
    ),
  ).toBe(true);
  timings.total_ms = Math.round(performance.now() - timingStart);
  console.info("Historical import validation timings (milliseconds):", timings);
});

test("exact reruns preserve every row and audit entry, while edited imported content aborts without overwriting", async () => {
  const before = await snapshot();
  await db.exec(sql());
  expect(await snapshot()).toEqual(before);
  const first = manifest.records[0];
  await rejectsAtomically(() =>
    asStaff(() =>
      db.query(
        `update ${first.collection} set title='Later reviewed title edit' where id=$1`,
        [first.document_id],
      ),
    ),
  );
});
