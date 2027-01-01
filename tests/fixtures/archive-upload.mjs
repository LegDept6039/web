// Isolated archive-writer transport fixture. Never imported by application code.
import "./archive-path.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

if (process.env.PORTAL_ARCHIVE_UPLOAD_TEST_FIXTURE === "1") {
  const previousFetch = globalThis.fetch;
  const files = new Map();
  const uploads = new Map();
  const inspections = new Map();
  const calls = [];
  const saved = [];
  let conflictConsumed = false;
  let generation;
  const revision = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const pdf = (label) => Buffer.from(`%PDF-1.7\n${label}\n%%EOF\n`);
  const state = () => {
    const path = process.env.ARCHIVE_PATH_FIXTURE_STATE;
    return path && existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : {};
  };
  const snapshot = () => {
    if (process.env.ARCHIVE_UPLOAD_FIXTURE_OUTPUT)
      writeFileSync(
        process.env.ARCHIVE_UPLOAD_FIXTURE_OUTPUT,
        JSON.stringify({
          files: Object.fromEntries(
            [...files].map(([path, bytes]) => [
              path,
              {
                revision: revision(bytes),
                bytes: bytes.toString("base64"),
              },
            ]),
          ),
          calls,
          saved,
          pending: [...uploads].map(([uploadId, upload]) => ({
            uploadId,
            path: upload.path,
            activated: upload.activated,
            beforeRevision: upload.before ? revision(upload.before) : null,
          })),
        }),
      );
  };
  const response = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === "string" ? input : input.url || String(input),
    );
    const next = state();
    if (generation !== next.reset) {
      files.clear();
      uploads.clear();
      inspections.clear();
      calls.length = 0;
      saved.length = 0;
      conflictConsumed = false;
      files.set("Resolution/2026/RN2322026.pdf", pdf("original 232 PDF"));
      files.set("Minutes/2026/MINUTE19102026.pdf", pdf("original Minutes PDF"));
      files.set("Agenda/2026/AGENDA19102026.pdf", pdf("original Agenda PDF"));
      for (const [path, label] of Object.entries(next.files || {})) {
        if (label === null) files.delete(path);
        else files.set(path, pdf(label));
      }
      generation = next.reset;
      snapshot();
    }
    const method = init.method || "GET";
    // The public resolution page checks availability on the server before
    // embedding an archive PDF. Browser context.route mocks do not intercept
    // this HEAD request; expose only the writer fixture's active file bytes.
    if (
      url.origin === "https://reader.example.test" &&
      ["GET", "HEAD"].includes(method)
    ) {
      const path = decodeURIComponent(url.pathname.slice(1));
      const bytes = files.get(path);
      return new Response(method === "HEAD" ? null : (bytes ?? null), {
        status: bytes ? 200 : 404,
        headers: {
          "Content-Type": bytes ? "application/pdf" : "text/html",
          "Cache-Control": "no-store",
        },
      });
    }
    if (url.origin === "https://writer.example.test") {
      if (
        new Headers(init.headers).get("Authorization") !==
        `Bearer ${process.env.ARCHIVE_UPLOAD_TOKEN}`
      )
        return response({ error: "Unauthorized" }, 401);
      calls.push({
        method,
        path: url.pathname,
        target: url.searchParams.get("path"),
      });
      if (url.pathname === "/v1/files" && method === "GET") {
        const path = url.searchParams.get("path");
        const sequence = inspections.get(path) || 0;
        inspections.set(path, sequence + 1);
        const rule = next.inspections?.[path]?.[sequence] || {};
        const bytes = files.get(path);
        snapshot();
        if (rule.gate) {
          const until = Date.now() + 12000;
          while (!existsSync(rule.gate) && Date.now() < until)
            await new Promise((resolve) => setTimeout(resolve, 25));
          if (!existsSync(rule.gate)) return response({}, 503);
        }
        if (rule.status) return response({}, rule.status);
        return response({
          path,
          exists: Boolean(bytes),
          revision: bytes ? revision(bytes) : null,
        });
      }
      const match = url.pathname.match(
        /^\/v1\/uploads\/([a-f0-9-]{36})(?:\/(activate|rollback|finalize))?$/,
      );
      if (!match) return response({}, 404);
      const [, uploadId, action] = match;
      if (method === "PUT" && !action) {
        if (next.failStage) {
          snapshot();
          return response({}, 503);
        }
        const path = url.searchParams.get("path");
        const before = files.get(path);
        if (
          url.searchParams.get("expected") !==
          (before ? revision(before) : "absent")
        )
          return response({}, 409);
        const bytes = Buffer.from(init.body);
        uploads.set(uploadId, { path, before, bytes, activated: false });
        snapshot();
        return response({
          uploadId,
          path,
          revision: revision(bytes),
          state: "staged",
        });
      }
      const upload = uploads.get(uploadId);
      if (!upload) return response({}, 404);
      if (action === "activate") {
        if (next.failActivate) {
          snapshot();
          return response({}, 503);
        }
        files.set(upload.path, upload.bytes);
        upload.activated = true;
      } else if (action === "rollback") {
        if (upload.activated) {
          if (upload.before) files.set(upload.path, upload.before);
          else files.delete(upload.path);
        }
        uploads.delete(uploadId);
      } else if (action === "finalize") uploads.delete(uploadId);
      else return response({}, 404);
      snapshot();
      return response({
        uploadId,
        path: upload.path,
        revision: revision(upload.bytes),
        state: {
          activate: "active",
          rollback: "rolled_back",
          finalize: "finalized",
        }[action],
      });
    }
    if (
      (next.databaseConflict ||
        (next.databaseConflictOnce && !conflictConsumed)) &&
      url.hostname === "fixture.supabase.test" &&
      [
        "/rest/v1/resolutions",
        "/rest/v1/ordinances",
        "/rest/v1/municipal_documents",
      ].includes(url.pathname) &&
      method === "PATCH"
    ) {
      conflictConsumed = true;
      return response([]);
    }
    if (
      next.databaseUnavailable &&
      url.hostname === "fixture.supabase.test" &&
      [
        "/rest/v1/resolutions",
        "/rest/v1/ordinances",
        "/rest/v1/municipal_documents",
      ].includes(url.pathname) &&
      method === "PATCH"
    )
      return response(
        { message: "Fixture database connection lost after save" },
        503,
      );
    if (
      next.databasePathCollision &&
      url.hostname === "fixture.supabase.test" &&
      url.pathname === "/rest/v1/municipal_documents" &&
      method === "PATCH"
    )
      return response(
        { code: "23505", message: "Fixture concurrent archive_path binding" },
        409,
      );
    const result = await previousFetch(input, init);
    if (
      result.ok &&
      method === "PATCH" &&
      url.hostname === "fixture.supabase.test" &&
      [
        "/rest/v1/resolutions",
        "/rest/v1/ordinances",
        "/rest/v1/municipal_documents",
      ].includes(url.pathname)
    ) {
      const rows = await result.clone().json();
      const changes = JSON.parse(init.body);
      for (const row of rows)
        saved.push({
          id: row.id,
          number: changes.number,
          year: changes.year,
          archive_path: changes.archive_path,
        });
      snapshot();
    }
    return result;
  };
}
