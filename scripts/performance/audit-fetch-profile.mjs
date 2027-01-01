// Local-only opt-in instrumentation. No credentials, cookies or response content are logged.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
await import("../../tests/fixtures/supabase.mjs");
const target = process.env.PERFORMANCE_AUDIT_LOG;
if (!target)
  throw new Error("PERFORMANCE_AUDIT_LOG is required for profiling.");
if (process.env.SUPABASE_URL !== "https://fixture.supabase.test")
  throw new Error("The audit corpus must use the local fixture transport.");
mkdirSync(dirname(target), { recursive: true });
const originalFetch = globalThis.fetch;
const delay = Number(process.env.PERFORMANCE_AUDIT_DELAY_MS || 35);
function parts(value) {
  let depth = 0,
    start = 0;
  const result = [];
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++;
    if (value[i] === ")") depth--;
    if (value[i] === "," && depth === 0) {
      result.push(value.slice(start, i));
      start = i + 1;
    }
  }
  result.push(value.slice(start));
  return result.filter(Boolean);
}
function project(row, select) {
  if (!row || typeof row !== "object" || !select || select === "*") return row;
  const result = {};
  for (const part of parts(select)) {
    if (part === "*") {
      Object.assign(result, row);
      continue;
    }
    const bracket = part.indexOf("(");
    if (bracket >= 0) {
      const relation = part.slice(0, bracket);
      const key = relation.includes(":")
        ? relation.split(":")[0]
        : relation.split("!")[0];
      const nested = part.slice(bracket + 1, -1);
      const value = row[key];
      result[key] = Array.isArray(value)
        ? value.map((item) => project(item, nested))
        : project(value ?? null, nested);
    } else {
      const [alias, column] = part.includes(":")
        ? part.split(":")
        : [part, part];
      if (Object.hasOwn(row, column)) result[alias] = row[column];
    }
  }
  return result;
}
globalThis.fetch = async function auditFetch(input, init) {
  const raw =
    typeof input === "string" || input instanceof URL ? input : input.url;
  const url = new URL(raw);
  if (url.hostname !== "fixture.supabase.test")
    return originalFetch(input, init);
  const startedAt = Date.now(),
    started = performance.now();
  await new Promise((resolve) => setTimeout(resolve, delay));
  const response = await originalFetch(input, init);
  const headersMs = performance.now() - started;
  const method = String(
    init?.method || (typeof input === "object" && input.method) || "GET",
  ).toUpperCase();
  let body = await response.clone().text(),
    rows = null;
  // The general regression fixture returns full rows; emulate PostgREST projections here.
  if (
    url.pathname.startsWith("/rest/v1/") &&
    !url.pathname.startsWith("/rest/v1/rpc/") &&
    method === "GET"
  ) {
    try {
      const parsed = JSON.parse(body);
      const result = Array.isArray(parsed)
        ? parsed.map((row) => project(row, url.searchParams.get("select")))
        : project(parsed, url.searchParams.get("select"));
      rows = Array.isArray(result) ? result.length : result ? 1 : 0;
      body = JSON.stringify(result);
    } catch {
      /* Errors remain exact fixture responses. */
    }
  }
  if (method === "HEAD") body = "";
  const signatureUrl = new URL(url);
  signatureUrl.searchParams.sort();
  appendFileSync(
    target,
    JSON.stringify({
      startedAt,
      finishedAt: Date.now(),
      method,
      kind: url.pathname.startsWith("/auth/")
        ? "auth"
        : url.pathname.startsWith("/rest/v1/rpc/")
          ? "rpc"
          : "rest",
      table: url.pathname.split("/").at(-1),
      status: response.status,
      signature: createHash("sha256")
        .update(method + " " + signatureUrl.pathname + signatureUrl.search)
        .digest("hex"),
      select: url.searchParams.get("select"),
      filterColumns: [...url.searchParams.keys()].filter(
        (key) => !["select", "order", "limit", "offset"].includes(key),
      ),
      limit: url.searchParams.get("limit"),
      offset: url.searchParams.get("offset"),
      rows,
      bodyBytes: Buffer.byteLength(body),
      headersMs,
      bodyMs: performance.now() - started,
    }) + "\n",
  );
  return new Response(
    method === "HEAD" || [204, 205, 304].includes(response.status)
      ? null
      : body,
    {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    },
  );
};
