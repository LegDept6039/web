// Operation-level membership-read measurement. No hosted access, authentication bypass or database writes.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const directory = path.resolve("outputs/performance-audit-20261229");
await mkdir(directory, { recursive: true });
async function load(file) {
  const exports = {};
  const source = await readFile(file, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(
    compiled,
    {
      exports,
      require(name) {
        if (name === "react")
          return { cache: (functionIdentity) => functionIdentity };
        if (
          name === "server-only" ||
          name.startsWith(".") ||
          name.startsWith("@/")
        )
          return {};
        throw new Error(`Unexpected dependency in measured helper: ${name}`);
      },
    },
    { filename: file },
  );
  return exports;
}
const beforeModule = await load(
  "tmp/performance-before/lib/offices/server.ts.txt",
);
const afterModule = await load("lib/offices/access-directory.ts");
const uuid = (prefix, i) =>
  `${prefix}-0000-4000-8000-${String(i).padStart(12, "0")}`;
const results = [];
for (const scenario of [
  { users: 0, membershipsPerUser: 3, serverCap: 1000 },
  { users: 1, membershipsPerUser: 3, serverCap: 1000 },
  { users: 25, membershipsPerUser: 3, serverCap: 1000 },
  { users: 25, membershipsPerUser: 10, serverCap: 1000 },
  { users: 25, membershipsPerUser: 3, serverCap: 7 },
]) {
  const ids = Array.from({ length: scenario.users }, (_, i) =>
    uuid("60000000", i + 1),
  );
  const data = [...ids, uuid("60000000", 999)].flatMap((user_id, i) =>
    Array.from({ length: scenario.membershipsPerUser }, (_, j) => ({
      user_id,
      office_id: uuid("70000000", j + 1),
      permission_level: ["viewer", "editor", "manager"][(i + j) % 3],
        created_at: "2026-12-29T00:00:00+00:00",
    })),
  );
  const phaseResults = [];
  for (const phase of ["before", "after"]) {
    const requests = [];
    let responseJsonBytes = 0;
    const client = {
      from(table) {
        if (table !== "user_office_access")
          throw new Error("Unexpected measured table.");
        const predicates = [],
          orders = [];
        let select = "*",
          first = 0,
          last = Infinity;
        const query = {
          select(value) {
            select = value;
            return query;
          },
          eq(column, value) {
            predicates.push((row) => row[column] === value);
            return query;
          },
          in(column, values) {
            predicates.push((row) => values.includes(row[column]));
            return query;
          },
          is(column, value) {
            return query.eq(column, value);
          },
          order(column) {
            orders.push(column);
            return query;
          },
          range(a, b) {
            first = a;
            last = b;
            return query;
          },
          overrideTypes() {
            return query;
          },
          then(done, fail) {
            const matched = data
              .filter((row) => predicates.every((predicate) => predicate(row)))
              .sort((a, b) => {
                for (const key of orders) {
                  const value = String(a[key]).localeCompare(String(b[key]));
                  if (value) return value;
                }
                return 0;
              });
            let rows = matched.slice(
              first,
              Math.min(last + 1, first + scenario.serverCap),
            );
            if (select !== "*")
              rows = rows.map((row) =>
                Object.fromEntries(
                  select.split(",").map((key) => [key, row[key]]),
                ),
              );
            requests.push({
              table,
              select,
              offset: first,
              requested: last - first + 1,
              returned: rows.length,
              count: matched.length,
            });
            responseJsonBytes += Buffer.byteLength(JSON.stringify(rows));
            return Promise.resolve({
              data: rows,
              error: null,
              count: matched.length,
            }).then(done, fail);
          },
        };
        return query;
      },
    };
    const output =
      phase === "before"
        ? (
            await Promise.all(
              ids.map((userId) =>
                beforeModule.readOfficeAccess(client, userId),
              ),
            )
          ).flat()
        : await afterModule.readOfficeAccessDirectory(client, ids);
    const normalized = output
      .map((row) => ({
        user_id: row.user_id,
        office_id: row.office_id,
        permission_level: row.permission_level,
      }))
      .sort(
        (a, b) =>
          a.user_id.localeCompare(b.user_id) ||
          a.office_id.localeCompare(b.office_id),
      );
    phaseResults.push({
      phase,
      requests: requests.length,
      responseJsonBytes,
      returnedMemberships: output.length,
      membershipData: normalized,
      calls: requests,
    });
  }
  const preserved =
    JSON.stringify(phaseResults[0].membershipData) ===
    JSON.stringify(phaseResults[1].membershipData);
  if (
    !preserved ||
    phaseResults.some(
      (phase) =>
        phase.returnedMemberships !==
        scenario.users * scenario.membershipsPerUser,
    )
  )
    throw new Error(
      "Membership preservation failed in the measurement fixture.",
    );
  results.push({
    ...scenario,
    preserved,
    before: phaseResults[0],
    after: phaseResults[1],
  });
}
await writeFile(
  path.join(directory, "users-access-before-after.json"),
  JSON.stringify(
    {
      methodology:
        "Real captured pre-change readOfficeAccess helper repeated for visible user IDs versus real batched readOfficeAccessDirectory. Isolated Supabase transport double; request/decoded JSON byte counts only. Existing superadmin/session/permission guards are outside this helper and remain in the page. No browser or hosted SQL timing claims. Foreign-user rows are present but must not be returned.",
      results,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    results.map((row) => ({
      users: row.users,
      membershipsPerUser: row.membershipsPerUser,
      serverCap: row.serverCap,
      preserved: row.preserved,
      requests: [row.before.requests, row.after.requests],
      bytes: [row.before.responseJsonBytes, row.after.responseJsonBytes],
    })),
  ),
);
