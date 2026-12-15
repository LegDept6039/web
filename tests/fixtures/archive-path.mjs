// Isolated, opt-in CMS fixture. Never imported by production application code.
import "./supabase.mjs";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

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
  // NAS availability changes must not rewrite the fixture's CMS records.
  const recordGeneration = (next) =>
    JSON.stringify({ reset: next.reset, records: next.records });
  function logRequest(url, init) {
    const output = process.env.AUTOMATIC_ARCHIVE_FIXTURE_LOG;
    if (!output) return;
    const requestHeaders = new Headers(init.headers);
    appendFileSync(
      output,
      `${JSON.stringify({
        url: url.href,
        method: init.method || "GET",
        cache: init.cache,
        redirect: init.redirect,
        credentials: init.credentials,
        headers: Object.fromEntries(requestHeaders),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      })}\n`,
    );
  }
  function numberedPath(collection, row) {
    const year = Number(row.year);
    if (!Number.isInteger(year) || year < 1000 || year > 9999) return;
    const reference = String(row.number || "");
    if (
      [...reference].some((letter) => {
        const code = letter.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      return;
    let number = reference
      .trim()
      .replace(/^(?:Resolution|Ordinance)\s+(?:No\.?\s*)?/i, "");
    const suffix = number.match(/-([1-9][0-9]{3})$/);
    if (suffix) {
      if (Number(suffix[1]) !== year) return;
      number = number.slice(0, -suffix[0].length);
    }
    if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(number) || number.length > 80)
      return;
    const folder = collection === "resolutions" ? "Resolution" : "Ordinance";
    const prefix = collection === "resolutions" ? "RN" : "ON";
    return `${folder}/${year}/${prefix}${number}${year}.pdf`;
  }
  // This transport implements the RPC's contract. The real SQL is exercised in
  // data tests; this is deliberately not a substitute for policy verification.
  async function numberedPublished(path) {
    const match = /^(Resolution|Ordinance)\/([1-9][0-9]{3})\/[^/]+\.pdf$/i.exec(
      path || "",
    );
    if (!match) return false;
    const collection = match[1] === "Resolution" ? "resolutions" : "ordinances";
    const rows = await fixtureRequest(collection);
    const eligible = (row) =>
      row.published === true &&
      row.content_scope === "legislative" &&
      row.year === Number(match[2]);
    const reservations = rows.filter((row) => row.archive_path === path);
    if (reservations.length) return reservations.some(eligible);
    return (
      rows.filter(
        (row) =>
          row.archive_path == null &&
          eligible(row) &&
          numberedPath(collection, row) === path,
      ).length === 1
    );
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
      const row = {
        ...original,
        ...additions,
        id,
        number: id,
        title: id,
        ...(next.records?.[id] || {}),
      };
      await fixtureRequest(
        "resolutions",
        created ? "PATCH" : "POST",
        row,
        created ? id : undefined,
      );
    }
    const session = snapshots.get("session");
    for (const [id, type, additions] of [
      [
        "archive-minutes-221",
        "minutes",
        { archive_path: "Minutes/2026/MINUTE19102026.pdf" },
      ],
      [
        "archive-agenda-221",
        "agenda",
        { archive_path: "Agenda/2026/AGENDA19102026.pdf" },
      ],
      [
        "archive-private-minutes",
        "minutes",
        {
          date: "2026-11-09",
          session_id: "archive-session-232",
          archive_path: "Minutes/2026/MINUTE09112026.pdf",
          published: false,
        },
      ],
      ["archive-executive-order", "executive-order", {}],
      ["archive-minutes-collision", "minutes", {}],
    ]) {
      await fixtureRequest(
        "municipal_documents",
        created ? "PATCH" : "POST",
        {
          id,
          title:
            type === "agenda"
              ? "Agenda for the 64th Regular Session"
              : type === "minutes"
                ? "Minutes of the 64th Regular Session"
                : "Executive order archive exclusion",
          office_id: session.office_id,
          content_scope: "legislative",
          term_id: session.term_id,
          document_type: type,
          date: "2026-10-19",
          session_id: type === "executive-order" ? null : "archive-session-221",
          description: "Published session document for isolated archive tests.",
          archive_path: null,
          file_url: `https://legacy.example.test/${type}.pdf`,
          category_id: null,
          published: true,
          is_sample: false,
          deleted_at: null,
          sort_order: 1,
          created_at: session.created_at,
          updated_at: session.updated_at,
          ...additions,
          ...(next.records?.[id] || {}),
        },
        created ? id : undefined,
      );
    }
    created = true;
    generation = recordGeneration(next);
  }

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === "string" ? input : input.url || String(input),
    );
    const automaticReader =
      process.env.PORTAL_AUTOMATIC_ARCHIVE_TEST_FIXTURE === "1" &&
      url.origin === "https://reader.example.test";
    const reader =
      automaticReader ||
      ["test-archive.example.test", "changed-archive.example.test"].includes(
        url.hostname,
      );
    if (url.hostname !== "fixture.supabase.test" && !reader)
      return previousFetch(input, init);
    const next = state();
    if (generation !== recordGeneration(next)) {
      if (!resetting)
        resetting = reset(next).finally(() => {
          resetting = undefined;
        });
      await resetting;
    }
    logRequest(url, init);
    if (reader) {
      // Explicit-path suites expose only an existing, published binding. Their
      // automatic candidates remain absent, as before the availability check.
      if (!automaticReader) {
        const path = decodeURIComponent(url.pathname).replace(
          /^.*?(?=Resolution\/|Ordinance\/)/,
          "",
        );
        const collection = path.startsWith("Resolution/")
          ? "resolutions"
          : "ordinances";
        const rows = await fixtureRequest(collection);
        const exists = rows.some(
          (row) =>
            row.archive_path === path &&
            row.published === true &&
            row.content_scope === "legislative",
        );
        return new Response(null, {
          status: exists ? 200 : 404,
          headers: {
            "content-type": exists ? "application/pdf" : "text/html",
            "cache-control": "no-store",
          },
        });
      }
      const path = decodeURIComponent(url.pathname.slice(1));
      const file = next.readerFiles?.[path];
      if (file === "error") throw new TypeError("Fixture reader unavailable");
      if (file === "unavailable") return new Response(null, { status: 503 });
      if (file === "redirect")
        return new Response(null, {
          status: 302,
          headers: { location: "https://redirect.example.test/scan.pdf" },
        });
      if (!file || !(await numberedPublished(path)))
        return new Response(null, { status: 404 });
      return new Response(null, {
        status: 200,
        headers: {
          "content-type": file === "html" ? "text/html" : "application/pdf",
          "cache-control": "no-store",
        },
      });
    }
    if (url.pathname === "/rest/v1/rpc/is_published_numbered_archive_pdf") {
      const requestHeaders = new Headers(init.headers);
      if (
        init.method !== "POST" ||
        requestHeaders.get("apikey") !== "sb_publishable_fixture" ||
        requestHeaders.has("authorization")
      )
        return new Response(
          JSON.stringify({ message: "Anonymous RPC required" }),
          {
            status: 403,
            headers: { "content-type": "application/json" },
          },
        );
      if (next.lookupFailure)
        return new Response(
          JSON.stringify({ message: "Fixture lookup unavailable" }),
          {
            status: 503,
            headers: { "content-type": "application/json" },
          },
        );
      const body = JSON.parse(String(init.body || "{}"));
      return new Response(
        JSON.stringify(await numberedPublished(body.p_path)),
        {
          headers: { "content-type": "application/json" },
        },
      );
    }
    if (
      next.lookupFailure &&
      ["/rest/v1/resolutions", "/rest/v1/municipal_documents"].includes(
        url.pathname,
      ) &&
      url.searchParams.has("archive_path")
    )
      return new Response(
        JSON.stringify({ message: "Fixture lookup unavailable" }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    // Preserve literal equality values. Rewriting quoted values here would
    // hide a production query bug instead of matching PostgREST behavior.
    return previousFetch(input, init);
  };
}
