import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { definitions } from "../../lib/content/schema";
import * as config from "../../lib/legislative/config";
import * as csv from "../../lib/legislative/document-csv";
import * as policy from "../../lib/legislative/document-session-policy";
import * as terms from "../../lib/legislative/terms";
import { formatDate } from "../../lib/utils";
import { parseLegislative } from "../../lib/legislative/validation";
import type * as Assignment from "../../lib/legislative/term-assignment";
import type * as Transfer from "../../lib/legislative/document-transfer";
import type { OfficeContext } from "../../lib/offices/server";

function moduleExports<T>(
  path: string,
  dependencies: Record<string, unknown>,
): T {
  const exports = {};
  runInNewContext(
    ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      Error,
      FormData,
      TextEncoder,
      require(name: string) {
        if (!(name in dependencies))
          throw new Error(`Unexpected import: ${name}`);
        return dependencies[name];
      },
    },
  );
  return exports as T;
}

function harness(sessionReadError = false, pageSize = Infinity) {
  const reads: string[] = [];
  const termRecords = [
    {
      id: "ancient",
      name: "",
      start_date: "1986-07-01",
      end_date: "1989-06-30",
    },
    {
      id: "past",
      name: "Custom council name",
      start_date: "2022-07-01",
      end_date: "2025-06-30",
    },
    {
      id: "current",
      name: "",
      start_date: "2025-07-01",
      end_date: "2028-06-30",
    },
    {
      id: "future",
      name: "Next council",
      start_date: "2028-07-01",
      end_date: "2031-06-30",
    },
  ];
  const base = { office_id: "office", content_scope: "legislative" };
  const records: Record<string, Record<string, unknown>[]> = {
    committees: termRecords.map((term) => ({
      ...base,
      id: `${term.id}-committee`,
      term_id: term.id,
    })),
    officials: [],
    ordinances: [],
    resolutions: [],
    municipal_documents: [],
    sessions: [
      { id: "old-one", date: "2024-11-16", term_id: "past" },
      { id: "old-regular", date: "2024-11-18", term_id: "past" },
      { id: "old-special", date: "2024-11-18", term_id: "past" },
      { id: "modern-one", date: "2025-08-08", term_id: "current" },
      { id: "modern-regular", date: "2025-08-09", term_id: "current" },
      { id: "modern-special", date: "2025-08-09", term_id: "current" },
    ].map((session) => ({ ...base, ...session })),
  };
  const client = {
    from(table: string) {
      const filters: ((row: Record<string, unknown>) => boolean)[] = [];
      let start = 0,
        end = Infinity;
      const result = () => {
        reads.push(table);
        const matches = (records[table] || []).filter((row) =>
          filters.every((filter) => filter(row)),
        );
        return {
          data: matches.slice(start, Math.min(end + 1, start + pageSize)),
          error:
            table === "sessions" && sessionReadError
              ? { message: "Offline" }
              : null,
          count: matches.length,
        };
      };
      const query = {
        select() {
          return query;
        },
        eq(key: string, value: unknown) {
          filters.push((row) => row[key] === value);
          return query;
        },
        in(key: string, values: unknown[]) {
          filters.push((row) => values.includes(row[key]));
          return query;
        },
        order() {
          return query;
        },
        range(first: number, last: number) {
          start = first;
          end = last;
          return query;
        },
        async limit(count: number) {
          end = count - 1;
          return result();
        },
        async maybeSingle() {
          return { data: result().data[0] || null, error: null };
        },
        then(resolve: (value: ReturnType<typeof result>) => unknown) {
          return Promise.resolve(result()).then(resolve);
        },
      };
      return query;
    },
  };
  const shared = {
    "server-only": {},
    "./terms": terms,
    "./terms-server": {
      getTerms: async () => {
        reads.push("legislative_terms");
        return termRecords;
      },
    },
  };
  const assignment = moduleExports<typeof Assignment>(
    "lib/legislative/term-assignment.ts",
    { ...shared, "./document-session-policy": policy },
  );
  const transfer = moduleExports<typeof Transfer>(
    "lib/legislative/document-transfer.ts",
    {
      ...shared,
      "@/lib/utils": { formatDate },
      "@/lib/content/schema": { definitions },
      "@/lib/offices/server": { contentAllowed: () => true },
      "./config": config,
      "./document-csv": csv,
      "./validation": { parseLegislative },
      "./term-assignment": assignment,
    },
  );
  return {
    transfer,
    records,
    reads,
    context: {
      client,
      offices: [
        {
          id: "office",
          active: true,
          archived_at: null,
          department: "legislative",
        },
      ],
    } as unknown as OfficeContext,
  };
}

function source(
  date: string,
  session_id = "",
  number = "1",
  type: config.DocumentType = "ordinance",
) {
  const term =
    date < "1989-07-01"
      ? "ancient"
      : date < "2025-07-01"
        ? "past"
        : date < "2028-07-01"
          ? "current"
          : "future";
  return csv.parseDocumentCsv(
    csv.serializeDocumentCsv([
      {
        title: `Document ${number}`,
        number: ["ordinance", "resolution"].includes(type) ? number : "",
        date,
        description: "Full historical body",
        committee_id: ["ordinance", "resolution"].includes(type)
          ? `${term}-committee`
          : "",
        approval_mode: ["ordinance", "resolution"].includes(type)
          ? "mass_motion"
          : "",
        session_id,
      },
    ]),
  )[0];
}

async function importErrors(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    return (error as { errors: string[] }).errors.join("\n");
  }
  throw new Error("Expected the import preflight to reject the records.");
}

for (const type of ["ordinance", "resolution", "agenda", "minutes"] as const) {
  test(`${type} CSV imports every covered date without matching or auto-linking sessions`, async () => {
    const { transfer, context } = harness();
    const dates = [
      "1987-12-31",
      "1988-01-01",
      "2024-05-01",
      "2024-11-16",
      "2024-11-18",
      "2025-06-30",
      "2025-07-01",
      "2025-08-08",
      "2025-08-09",
      "2028-07-01",
    ];
    const rows = await transfer.prepareDocumentImport(
      context,
      "office",
      type,
      dates.map((date, index) => source(date, "", String(index + 1), type)),
    );
    expect(
      rows.map((row) => ({
        date: row.date_approved || row.date,
        term: row.term_id,
        session: row.session_id,
      })),
    ).toEqual(
      dates.map((date) => ({
        date,
        term:
          date < "1989-07-01"
            ? "ancient"
            : date < "2025-07-01"
              ? "past"
              : date < "2028-07-01"
                ? "current"
                : "future",
        session: null,
      })),
    );
  });

  test(`${type} CSV validates only explicitly supplied session links`, async () => {
    const { transfer, context } = harness();
    const modern = await transfer.prepareDocumentImport(
      context,
      "office",
      type,
      [source("2025-08-08", "modern-one", "1", type)],
    );
    expect(modern[0]).toMatchObject({
      session_id: "modern-one",
      term_id: "current",
    });
    const historical = await transfer.prepareDocumentImport(
      context,
      "office",
      type,
      [source("2024-11-18", "old-special", "1", type)],
    );
    expect(historical[0]).toMatchObject({
      session_id: "old-special",
      term_id: "past",
    });
    expect(
      await importErrors(
        transfer.prepareDocumentImport(context, "office", type, [
          source("2024-11-16", "modern-one", "1", type),
        ]),
      ),
    ).toContain("Session must match");
    expect(
      await importErrors(
        transfer.prepareDocumentImport(context, "office", type, [
          source("2024-05-01", "", "1", type),
          source("2025-07-01", "old-one", "2", type),
        ]),
      ),
    ).toContain("Record 2: Session must match");
    expect(
      await importErrors(
        transfer.prepareDocumentImport(context, "office", type, [
          source("", "", "1", type),
        ]),
      ),
    ).toContain(
      ["ordinance", "resolution"].includes(type)
        ? "date approved is required"
        : "date is required",
    );
    expect(
      await importErrors(
        transfer.prepareDocumentImport(context, "office", type, [
          source("1985-12-31", "", "1", type),
        ]),
      ),
    ).toContain("No Legislative Term covers this date");
  });
}

test("all document edits preserve omitted links and allow explicitly clearing them", () => {
  for (const type of [
    "ordinance",
    "resolution",
    "agenda",
    "minutes",
  ] as const) {
    const collection = config.documentCollection(type);
    const form = new FormData();
    for (const [key, value] of Object.entries({
      title: "Historical document",
      number: "1",
      date_approved: "2024-11-16",
      year: "2024",
      summary: "Body",
      committee_id: "past-committee",
      approval_mode: "mass_motion",
      document_type: type,
      date: "2024-11-16",
      description: "Body",
    }))
      form.set(key, value);
    const existing = { id: "saved", published: true, session_id: "old-one" };
    expect(parseLegislative(collection, form, existing).session_id).toBe(
      "old-one",
    );
    form.set("session_id", "");
    expect(parseLegislative(collection, form, existing).session_id).toBeNull();
    form.append("session_id", "old-one");
    expect(() => parseLegislative(collection, form, existing)).toThrow(
      "Choose one session",
    );
  }
});

test("CSV session notices identify matching unlinked records without adding links", async () => {
  const { transfer, context, records } = harness();
  records.sessions.forEach((session) => {
    session.name = String(session.id);
  });
  records.sessions.push(
    {
      id: "foreign-office",
      name: "Foreign session",
      date: "2025-08-08",
      term_id: "current",
      office_id: "other",
      content_scope: "legislative",
    },
    {
      id: "wrong-term",
      name: "Other term session",
      date: "2025-08-08",
      term_id: "past",
      office_id: "office",
      content_scope: "legislative",
    },
  );
  const rows = [
    { date_approved: "2025-08-08", term_id: "current", session_id: null },
    { date_approved: "2025-08-09", term_id: "current", session_id: null },
    { date_approved: "2025-08-10", term_id: "current", session_id: null },
    {
      date_approved: "2025-08-08",
      term_id: "current",
      session_id: "modern-one",
    },
  ];
  const before = structuredClone(rows);
  const notices = await transfer.readDocumentSessionNotices(
    context,
    "office",
    "ordinance",
    rows,
  );
  expect(notices).toEqual([
    "Record 1: A session already exists on August 8, 2025: modern-one. No session link was added.",
    "Record 2: 2 sessions already exist on August 9, 2025: modern-regular; modern-special. No session link was added.",
  ]);
  expect(rows).toEqual(before);
  expect(notices.join(" ")).not.toContain("Foreign");
  expect(notices.join(" ")).not.toContain("Other term");
  const eoNotices = await transfer.readDocumentSessionNotices(
    context,
    "office",
    "executive-order",
    [{ date: "2025-08-08", term_id: "current", session_id: null }],
  );
  expect(eoNotices).toHaveLength(1);
});

test("unavailable session notices do not block otherwise valid unlinked CSV records", async () => {
  const { transfer, context } = harness(true);
  const rows = await transfer.prepareDocumentImport(
    context,
    "office",
    "ordinance",
    [source("2025-08-08")],
  );
  expect(rows[0].session_id).toBeNull();
  expect(
    await transfer.readDocumentSessionNotices(
      context,
      "office",
      "ordinance",
      rows,
    ),
  ).toEqual([
    "Session availability could not be checked. Review optional session links in Edit.",
  ]);
});

test("CSV session notices finish when session results use short pages", async () => {
  const { transfer, context, records } = harness(false, 1);
  records.sessions.forEach((session) => {
    session.name = String(session.id);
  });
  expect(
    await transfer.readDocumentSessionNotices(context, "office", "agenda", [
      { date: "2025-08-09", term_id: "current", session_id: null },
    ]),
  ).toEqual([
    "Record 1: 2 sessions already exist on August 9, 2025: modern-regular; modern-special. No session link was added.",
  ]);
});

test("100 distinct CSV authors are batched with cap-safe reads and per-record term validation", async () => {
  const { transfer, context, records, reads } = harness(false, 7);
  records.officials = Array.from({ length: 100 }, (_, i) => ({
    id: `author-${i}`,
    office_id: "office",
    content_scope: "legislative",
    term_id: "current",
    legislative_role: "SANGGUNIANG_BAYAN",
  }));
  const sourceRows = records.officials.map((official, i) => ({
    ...source("2025-08-08", "modern-one", String(i + 1)),
    author_id: String(official.id),
    approval_mode: "authored",
  }));
  const rows = await transfer.prepareDocumentImport(
    context,
    "office",
    "ordinance",
    sourceRows,
  );
  expect(rows).toHaveLength(100);
  expect(reads.filter((table) => table === "legislative_terms")).toHaveLength(
    1,
  );
  expect(reads.filter((table) => table === "officials")).toHaveLength(15);
  expect(reads.filter((table) => table === "committees")).toHaveLength(1);
  expect(reads.filter((table) => table === "sessions")).toHaveLength(1);
  records.officials[99].term_id = "past";
  expect(
    await importErrors(
      transfer.prepareDocumentImport(
        context,
        "office",
        "ordinance",
        sourceRows,
      ),
    ),
  ).toContain(
    "Record 100: Choose related records from this Legislative office and term.",
  );
  records.officials[99].term_id = "current";
  records.sessions.find((session) => session.id === "modern-one")!.date =
    "2025-08-09";
  expect(
    await importErrors(
      transfer.prepareDocumentImport(
        context,
        "office",
        "ordinance",
        sourceRows,
      ),
    ),
  ).toContain("Record 100: Session must match the document date");
});
