import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { SupabaseClient } from "@supabase/supabase-js";
import type * as Directory from "../../lib/offices/access-directory";

type Row = Directory.UserOfficeAccess & { created_at?: string };
type Call = {
  table: string;
  columns: string;
  ids: string[];
  orders: string[];
  range: [number, number];
  exactCount: boolean;
};

function reader() {
  const fixtureModule = {};
  runInNewContext(
    ts.transpileModule(
      readFileSync("lib/offices/access-directory.ts", "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
    { exports: fixtureModule, require: () => ({}) },
  );
  return (fixtureModule as typeof Directory).readOfficeAccessDirectory;
}

function transport(
  rows: Row[],
  options: {
    cap?: number;
    failAt?: number;
    incompleteAt?: number;
    missingCount?: boolean;
    countChangeAt?: number;
    ignoreFilter?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = {
        table,
        columns: "",
        ids: [],
        orders: [],
        range: [0, 199],
        exactCount: false,
      };
      const query = {
        select(columns: string, settings: { count: string }) {
          call.columns = columns;
          call.exactCount = settings.count === "exact";
          return query;
        },
        in(key: string, ids: string[]) {
          expect(key).toBe("user_id");
          call.ids = ids;
          return query;
        },
        order(key: string) {
          call.orders.push(key);
          return query;
        },
        range(first: number, last: number) {
          call.range = [first, last];
          return query;
        },
        async overrideTypes() {
          calls.push(call);
          if (calls.length === options.failAt) {
            return { data: null, count: null, error: { code: "42501" } };
          }
          const visible = rows
            .filter(
              (row) => options.ignoreFilter || call.ids.includes(row.user_id),
            )
            .sort((left, right) => {
              for (const column of call.orders) {
                const difference = String(
                  left[column as keyof Row],
                ).localeCompare(String(right[column as keyof Row]));
                if (difference) return difference;
              }
              return 0;
            });
          const data =
            calls.length === options.incompleteAt
              ? []
              : visible
                  .slice(
                    call.range[0],
                    Math.min(
                      call.range[1] + 1,
                      call.range[0] + (options.cap ?? 200),
                    ),
                  )
                  .map((row) =>
                    Object.fromEntries(
                      call.columns
                        .split(",")
                        .map((column) => [column, row[column as keyof Row]]),
                    ),
                  );
          return {
            data,
            error: null,
            count: options.missingCount
              ? null
              : visible.length +
                (calls.length === options.countChangeAt ? 1 : 0),
          };
        },
      };
      return query;
    },
  };
  return { calls, client: client as unknown as SupabaseClient };
}

const users = Array.from({ length: 25 }, (_, index) => `user-${index}`);
const memberships: Row[] = [...users, "off-page-user"].flatMap((user_id) =>
  ["viewer", "editor", "manager"].map((permission_level, index) => ({
    user_id,
    office_id: `office-${index}`,
    permission_level: permission_level as Row["permission_level"],
    created_at: "2026-12-29T00:00:00+00:00",
  })),
);

test("25 directory users share one authenticated membership read with every office and permission preserved", async () => {
  const { client, calls } = transport(memberships);
  const result = await reader()(client, users);
  expect(result).toHaveLength(75);
  expect(result).toEqual(
    memberships
      .filter((row) => users.includes(row.user_id))
      .sort(
        (left, right) =>
          left.user_id.localeCompare(right.user_id) ||
          left.office_id.localeCompare(right.office_id),
      )
      .map(({ user_id, office_id, permission_level }) => ({
        user_id,
        office_id,
        permission_level,
      })),
  );
  expect(calls).toEqual([
    {
      table: "user_office_access",
      columns: "user_id,office_id,permission_level",
      ids: users,
      orders: ["user_id", "office_id"],
      range: [0, 199],
      exactCount: true,
    },
  ]);
});

test("membership row caps preserve all assignments without skipping or repeating users", async () => {
  const { client, calls } = transport(memberships, { cap: 7 });
  const result = await reader()(client, [...users, users[0]]);
  expect(result).toHaveLength(75);
  expect(
    new Set(result.map((row) => `${row.user_id}:${row.office_id}`)).size,
  ).toBe(75);
  expect(calls).toHaveLength(11);
  expect(calls.map((call) => call.range[0])).toEqual([
    0, 7, 14, 21, 28, 35, 42, 49, 56, 63, 70,
  ]);
  expect(calls.every((call) => call.ids.length === 25)).toBe(true);
});

test("empty account pages make zero membership requests and users without assignments stay empty", async () => {
  const { client, calls } = transport(memberships);
  expect(await reader()(client, [])).toEqual([]);
  expect(calls).toHaveLength(0);
  expect(await reader()(client, ["unassigned-user"])).toEqual([]);
  expect(calls).toHaveLength(1);
});

test("permission errors and incomplete membership pages never return partial access", async () => {
  for (const options of [
    { cap: 7, failAt: 2 },
    { cap: 7, incompleteAt: 2 },
    { missingCount: true },
    { cap: 7, countChangeAt: 2 },
    { ignoreFilter: true },
  ]) {
    const { client } = transport(memberships, options);
    let message = "No error returned";
    try {
      await reader()(client, users);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe("Unable to load office assignments.");
  }
});
