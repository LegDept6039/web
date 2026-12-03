// Isolated, opt-in CMS fixture. Never imported by production application code.
import "./supabase.mjs";
import { existsSync, readFileSync } from "node:fs";

if (process.env.PORTAL_ARCHIVE_PATH_TEST_FIXTURE === "1") {
  const previousFetch = globalThis.fetch;
  const origin = "https://fixture.supabase.test";
  const headers = {
    apikey: "sb_secret_fixture_test",
    "content-type": "application/json",
  };
  const snapshots = new Map();
  let generation;
  let resetting;
  let created = false;

  function state() {
    const path = process.env.ARCHIVE_PATH_FIXTURE_STATE;
    return path && existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : {};
  }
  async function fixtureRequest(table, method = "GET", body, id) {
    const url = new URL(`${origin}/rest/v1/${table}`);
    if (id) url.searchParams.set("id", `eq.${id}`);
    const response = await previousFetch(url.href, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok)
      throw new Error(
        `Archive test initialization failed: ${table} ${method} ${response.status}`,
      );
    return response.json();
  }
  async function reset(next) {
    if (!snapshots.has("session"))
      snapshots.set(
        "session",
        (await fixtureRequest("sessions")).find(
          (row) => row.id === "motion-session",
        ),
      );
    for (const [id, number, date] of [
      ["archive-session-221", "64", "2026-10-19"],
      ["archive-session-232", "66", "2026-11-09"],
    ])
      await fixtureRequest(
        "sessions",
        created ? "PATCH" : "POST",
        {
          ...snapshots.get("session"),
          id,
          number,
          date,
          name: `${number}th Regular Session`,
        },
        created ? id : undefined,
      );
    for (const collection of ["resolutions", "ordinances"]) {
      if (!snapshots.has(collection))
        snapshots.set(
          collection,
          (await fixtureRequest(collection)).filter((row) =>
            row.id.startsWith("motion-"),
          ),
        );
      for (const original of snapshots.get(collection)) {
        const defaultArchive =
          original.id === "motion-resolution-mass_motion"
            ? "Resolution/2026/RN2322026.pdf"
            : null;
        await fixtureRequest(
          collection,
          "PATCH",
          {
            ...original,
            ...(collection === "resolutions"
              ? original.id === "motion-resolution-authored"
                ? {
                    number: "221-2026",
                    date_approved: "2026-10-19",
                    session_id: "archive-session-221",
                  }
                : {
                    number: "232-2026",
                    date_approved: "2026-11-09",
                    session_id: "archive-session-232",
                  }
              : {}),
            archive_path: defaultArchive,
            pdf_url:
              collection === "resolutions"
                ? "https://legacy.example.test/resolution.pdf"
                : "https://legacy.example.test/ordinance.pdf",
            published: true,
            ...(next.records?.[original.id] || {}),
          },
          original.id,
        );
      }
    }
    const original = snapshots.get("resolutions")[0];
    for (const [id, additions] of [
      [
        "archive-private",
        { archive_path: "Resolution/2026/Private.pdf", published: false },
      ],
      [
        "archive-executive",
        {
          archive_path: "Resolution/2026/Executive.pdf",
          content_scope: "executive",
          published: true,
        },
      ],
      [
        "archive-wrong-year",
        {
          archive_path: "Resolution/2025/WrongYear.pdf",
          year: 2026,
          published: true,
        },
      ],
    ]) {
      const row = { ...original, ...additions, id, number: id, title: id };
      await fixtureRequest(
        "resolutions",
        created ? "PATCH" : "POST",
        row,
        created ? id : undefined,
      );
    }
    created = true;
    generation = JSON.stringify(next);
  }

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === "string" ? input : input.url || String(input),
    );
    if (url.hostname !== "fixture.supabase.test")
      return previousFetch(input, init);
    const next = state();
    if (generation !== JSON.stringify(next)) {
      if (!resetting)
        resetting = reset(next).finally(() => {
          resetting = undefined;
        });
      await resetting;
    }
    if (
      next.lookupFailure &&
      url.pathname === "/rest/v1/resolutions" &&
      url.searchParams.has("archive_path")
    )
      return new Response(
        JSON.stringify({ message: "Fixture lookup unavailable" }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    const archiveFilter = url.searchParams.get("archive_path");
    if (
      url.pathname.startsWith("/rest/v1/") &&
      archiveFilter?.startsWith('eq."')
    ) {
      // The shared fixture supports literal eq values; PostgREST also accepts
      // quoted strings, which the real public lookup correctly uses.
      url.searchParams.set(
        "archive_path",
        `eq.${JSON.parse(archiveFilter.slice(3))}`,
      );
      return previousFetch(url.href, init);
    }
    return previousFetch(input, init);
  };
}
