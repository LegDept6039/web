// Operation-level measurement of the real CSV preflight code; no hosted writes.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const phase = process.argv[2] || "after";
const original = process.argv.includes("--original");
if (
  original &&
  !existsSync("tmp/performance-before/lib/legislative/document-transfer.ts.txt")
)
  throw new Error(
    "The captured pre-change source is required for --original. Restore it from the baseline revision before measuring; never label current code as the baseline.",
  );
const latency = 2;
function loadModule(file, modules = new Map()) {
  file = resolve(file);
  if (modules.has(file)) return modules.get(file);
  const exports = {};
  modules.set(file, exports);
  const snapshot = resolve(
    "tmp/performance-before",
    file.slice(resolve(".").length + 1) + ".txt",
  );
  const source = readFileSync(
    original && existsSync(snapshot) ? snapshot : file,
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(
    code,
    {
      exports,
      FormData,
      TextEncoder,
      crypto,
      URL,
      process,
      require(name) {
        if (name === "server-only") return {};
        if (name === "next/server") return { connection: async () => {} };
        if (name === "@/lib/offices/server")
          return { contentAllowed: () => true };
        if (name.startsWith(".") || name.startsWith("@/")) {
          let target = name.startsWith("@/")
            ? resolve(name.slice(2))
            : resolve(dirname(file), name);
          if (existsSync(target + ".ts")) target += ".ts";
          else if (existsSync(target + ".tsx")) target += ".tsx";
          return loadModule(target, modules);
        }
        return require(name);
      },
    },
    { filename: file },
  );
  return exports;
}

const { prepareDocumentImport } = loadModule(
  "lib/legislative/document-transfer.ts",
);
const results = [];
for (const size of [1, 25, 100])
  for (const distinctAuthors of [false, true]) {
    const requests = [];
    let bytes = 0;
    const base = {
      office_id: "office",
      content_scope: "legislative",
      term_id: "term",
    };
    const tables = {
      legislative_terms: [
        {
          id: "term",
          name: "",
          start_date: "2025-07-01",
          end_date: "2028-06-30",
        },
      ],
      officials: Array.from({ length: size }, (_, i) => ({
        ...base,
        id: `author-${i}`,
        legislative_role: "SANGGUNIANG_BAYAN",
        description: "x".repeat(12000),
      })),
      committees: [
        { ...base, id: "committee", responsibility: "x".repeat(12000) },
      ],
      sessions: [],
      resolutions: [],
    };
    const client = {
      from(table) {
        const filters = [];
        let first = 0,
          last = Infinity,
          columns = "*",
          single = false;
        const query = {
          select(value) {
            columns = value;
            return query;
          },
          eq(key, value) {
            filters.push((row) => row[key] === value);
            return query;
          },
          in(key, values) {
            filters.push((row) => values.includes(row[key]));
            return query;
          },
          is(key, value) {
            return query.eq(key, value);
          },
          order() {
            return query;
          },
          range(a, b) {
            first = a;
            last = b;
            return query;
          },
          limit(n) {
            last = n - 1;
            return query;
          },
          maybeSingle() {
            single = true;
            return query;
          },
          then(done, fail) {
            return new Promise((resolve) => setTimeout(resolve, latency))
              .then(() => {
                requests.push(table);
                const matches = (tables[table] || []).filter((row) =>
                  filters.every((filter) => filter(row)),
                );
                let data = matches.slice(
                  first,
                  Math.min(last + 1, first + 500),
                );
                if (columns !== "*")
                  data = data.map((row) =>
                    Object.fromEntries(
                      columns
                        .split(",")
                        .filter((key) => key in row)
                        .map((key) => [key, row[key]]),
                    ),
                  );
                const result = {
                  data: single ? data[0] || null : data,
                  count: matches.length,
                  error: null,
                };
                bytes += Buffer.byteLength(JSON.stringify(result.data));
                return result;
              })
              .then(done, fail);
          },
        };
        return query;
      },
    };
    const context = {
      client,
      offices: [
        {
          id: "office",
          active: true,
          archived_at: null,
          department: "legislative",
        },
      ],
    };
    const rows = Array.from({ length: size }, (_, i) => ({
      id: "",
      title: `Measure ${i}`,
      number: String(i + 1),
      date: "2025-08-01",
      description: "Approved measure",
      author_id: `author-${distinctAuthors ? i : 0}`,
      co_author_id: "",
      co_author_2_id: "",
      committee_id: "committee",
      session_id: "",
      attachment_url: "",
      approval_mode: "authored",
    }));
    const start = performance.now();
    const prepared = await prepareDocumentImport(
      context,
      "office",
      "resolution",
      rows,
    );
    results.push({
      size,
      distinctAuthors,
      prepared: prepared.length,
      requests: requests.length,
      byTable: Object.fromEntries(
        [...new Set(requests)].map((table) => [
          table,
          requests.filter((t) => t === table).length,
        ]),
      ),
      responseJsonBytes: bytes,
      elapsedMs: +(performance.now() - start).toFixed(2),
      imposedLatencyMs: latency,
    });
  }
const directory = "outputs/performance-audit-20261229";
mkdirSync(directory, { recursive: true });
writeFileSync(
  `${directory}/document-import-${phase}.json`,
  JSON.stringify(
    {
      phase,
      kind: "real preflight with isolated Supabase transport double; not SQL execution",
      results,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(results, null, 2));
