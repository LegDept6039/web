import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Access } from "./permissions";

export type UserOfficeAccess = Access & { user_id: string };

/** Read every membership for only the users shown on the current directory page. */
export async function readOfficeAccessDirectory(
  client: SupabaseClient,
  userIds: readonly string[],
): Promise<UserOfficeAccess[]> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return [];

  const output: UserOfficeAccess[] = [];
  let expectedCount: number | undefined;
  for (;;) {
    const { data, error, count } = await client
      .from("user_office_access")
      .select("user_id,office_id,permission_level", { count: "exact" })
      .in("user_id", ids)
      .order("user_id")
      .order("office_id")
      .range(output.length, output.length + 199)
      .overrideTypes<UserOfficeAccess[], { merge: false }>();

    if (
      error ||
      !Array.isArray(data) ||
      count === null ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      (expectedCount !== undefined && count !== expectedCount) ||
      data.some(
        (row) =>
          !ids.includes(row.user_id) ||
          typeof row.office_id !== "string" ||
          !["viewer", "editor", "manager"].includes(row.permission_level),
      )
    ) {
      throw new Error("Unable to load office assignments.");
    }

    expectedCount = count;
    output.push(...data);
    if (output.length === count) return output;
    if (!data.length || output.length > count) {
      throw new Error("Unable to load office assignments.");
    }
  }
}
