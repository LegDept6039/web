// Synthetic local query-plan experiment. Never connects to or mutates a hosted database.
import { PGlite } from "@electric-sql/pglite";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const directory = path.resolve("outputs/performance-audit-20261229");
await mkdir(directory, { recursive: true });
const db = new PGlite();
const plans = [];
const rows = 75000;
const current = "20000000-0000-4000-8000-000000000009";
const historical = "20000000-0000-4000-8000-000000000004";
const fields = `r.id,r.number,r.title,r.date_approved,r.year,r.author,r.co_author,r.status,r.approval_mode,
  r.author_id,r.co_author_id,r.co_author_2_id,a.name author_name,c.name coauthor_name,d.name second_coauthor_name`;
const from = `public.resolutions r left join public.officials a on a.id=r.author_id
  left join public.officials c on c.id=r.co_author_id left join public.officials d on d.id=r.co_author_2_id`;
const base = "r.published and r.content_scope='legislative'";
const scenarios = [
  ["all", base],
  ["term", `${base} and r.term_id='${current}'`],
  ["historical-term", `${base} and r.term_id='${historical}'`],
  ["year", `${base} and r.year=2011`],
  ["term-year", `${base} and r.term_id='${historical}' and r.year=2011`],
];
function nodes(plan) {
  return [plan, ...(plan.Plans || []).flatMap(nodes)];
}
try {
  // Exact relevant archive columns/index shapes through migration047; constraints/triggers/RLS are intentionally not emulated.
  await db.exec(`
    create table public.officials(id text primary key,name text not null);
    insert into public.officials select 'official-'||i,'Synthetic Official '||i from generate_series(1,300) i;
    create table public.resolutions(id text primary key,number text not null,title text not null,date_approved date not null,
      year integer not null,author text not null,co_author text,status text not null,approval_mode text,
      author_id text,co_author_id text,co_author_2_id text,committee_id text,session_id text,
      summary text not null,pdf_url text,is_sample boolean not null,published boolean not null,
      sort_order integer not null,office_id uuid,content_scope text not null,term_id uuid);
    create index resolutions_published_order on public.resolutions(sort_order,id) where published=true;
    create index resolutions_office_idx on public.resolutions(office_id);
    create index resolutions_scope_idx on public.resolutions(content_scope,sort_order);
    create index resolutions_term_idx on public.resolutions(term_id);
    create index resolutions_author_id_idx on public.resolutions(author_id);
    create index resolutions_co_author_id_idx on public.resolutions(co_author_id);
    create index resolutions_co_author_2_id_idx on public.resolutions(co_author_2_id);
    create index resolutions_committee_id_idx on public.resolutions(committee_id);
    create index resolutions_session_id_idx on public.resolutions(session_id);
    insert into public.resolutions
    select 'resolution-'||lpad(i::text,7,'0'),lpad((1+i%900)::text,3,'0'),
      'Synthetic municipal archive resolution '||i||' concerning public services and municipal appropriations',
      date '2000-01-01'+((i*7919)%9862),
      extract(year from date '2000-01-01'+((i*7919)%9862))::integer,
      '',null,'Approved','authored','official-'||(1+i%300),case when i%3=0 then 'official-'||(1+(i+1)%300) end,
      null,null,null,repeat(md5(i::text),40),null,false,(i%5<>0),i,
      '10000000-0000-4000-8000-000000000004'::uuid,
      case when i%11=0 then 'executive' else 'legislative' end,
      ('20000000-0000-4000-8000-'||lpad((1+((extract(year from date '2000-01-01'+((i*7919)%9862))::integer-2000)/3))::text,12,'0'))::uuid
    from generate_series(1,${rows}) i;
    analyze public.officials; analyze public.resolutions;
  `);
  const phases = [
    ["existing-indexes", null],
    [
      "add-global-date",
      "create index resolutions_public_date on public.resolutions(date_approved desc,id) where published and content_scope='legislative'",
    ],
    [
      "add-term-date",
      "create index resolutions_public_term_date on public.resolutions(term_id,date_approved desc,id) where published and content_scope='legislative'",
    ],
    [
      "add-year-date",
      "create index resolutions_public_year_date on public.resolutions(year,date_approved desc,id) where published and content_scope='legislative'",
    ],
  ];
  for (const [phase, ddl] of phases) {
    if (ddl) await db.exec(ddl);
    await db.exec("analyze public.resolutions");
    for (const [scenario, where] of scenarios)
      for (const kind of ["page", "count"]) {
        const sql =
          kind === "page"
            ? `select ${fields} from ${from} where ${where} order by r.date_approved desc,r.id asc limit 25`
            : `select count(*) from public.resolutions r where ${where}`;
        for (let trial = 1; trial <= 3; trial++) {
          const result = await db.query(
            `explain(analyze,buffers,format json) ${sql}`,
          );
          const raw = result.rows[0]["QUERY PLAN"];
          const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
          const root = parsed[0];
          const flat = nodes(root.Plan);
          const record = {
            phase,
            scenario,
            kind,
            trial,
            sql,
            executionMs: root["Execution Time"],
            planningMs: root["Planning Time"],
            sharedHitBlocks: root.Plan["Shared Hit Blocks"] ?? null,
            sharedReadBlocks: root.Plan["Shared Read Blocks"] ?? null,
            indexes: [
              ...new Set(
                flat.map((node) => node["Index Name"]).filter(Boolean),
              ),
            ],
            scans: flat
              .filter((node) => /Scan/.test(node["Node Type"]))
              .map((node) => ({
                type: node["Node Type"],
                relation: node["Relation Name"],
                index: node["Index Name"],
                actualRows: node["Actual Rows"],
                loops: node["Actual Loops"],
                rowsRemovedByFilter: node["Rows Removed by Filter"] || 0,
              })),
            sorts: flat
              .filter((node) => /Sort/.test(node["Node Type"]))
              .map((node) => ({
                type: node["Node Type"],
                method: node["Sort Method"],
                rows: node["Actual Rows"],
              })),
            plan: root,
          };
          plans.push(record);
        }
        const last = plans.at(-1);
        console.log(
          JSON.stringify({
            phase,
            scenario,
            kind,
            ms: last.executionMs,
            indexes: last.indexes,
            sorts: last.sorts,
          }),
        );
      }
  }
  const schema = await db.query("select version() version");
  const median = (list) =>
    list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const summary = phases.flatMap(([phase, ddl]) =>
    scenarios.flatMap(([scenario]) =>
      ["page", "count"].map((kind) => {
        const items = plans.filter(
          (plan) =>
            plan.phase === phase &&
            plan.scenario === scenario &&
            plan.kind === kind,
        );
        return {
          phase,
          ddl,
          scenario,
          kind,
          medianExecutionMs: median(items.map((item) => item.executionMs)),
          medianSharedHitBlocks: median(
            items.map((item) => item.sharedHitBlocks),
          ),
          medianSharedReadBlocks: median(
            items.map((item) => item.sharedReadBlocks),
          ),
          indexes: items.at(-1).indexes,
          sorts: items.at(-1).sorts,
        };
      }),
    ),
  );
  await writeFile(
    path.join(directory, "archive-query-plans.json"),
    JSON.stringify(
      {
        methodology: {
          engine: schema.rows[0].version,
          environment:
            "Isolated in-memory PGlite PostgreSQL, synthetic 75000-row resolutions corpus, 300 officials, 27 years; 80% published and about 91% legislative; deterministic dates and nine synthetic terms",
          schema:
            "Minimal exact relevant columns/index shapes from migrations001/004/005/014/019/043; no RLS policies or ownership triggers; no hosted access",
          queries:
            "Public archive list projection with three author LEFT JOINs plus exact count. All/current term/historical term/year/term and year; latest date descending, id ascending; limit 25. Three repeats per phase; all phases use the same database and progressively add indexes.",
          limitations:
            "Planning/CPU/cache differ from hosted Supabase; buffers are local synthetic evidence. Local timings are index-choice diagnostics, not website or hosted DB performance claims.",
        },
        rows,
        summary,
        plans,
      },
      null,
      2,
    ),
  );
} finally {
  await db.close();
}
