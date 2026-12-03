// Read-only, opt-in transport for Preview PDF tests. Never imported by the app.
import "./resolution-archive.mjs";

if (process.env.PORTAL_PREVIEW_PDF_TEST_FIXTURE === "1") {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await previousFetch(input, init);
    const url = new URL(
      typeof input === "string" ? input : input.url || String(input),
    );
    if (
      url.hostname !== "fixture.supabase.test" ||
      url.pathname !== "/rest/v1/resolutions" ||
      !response.ok
    )
      return response;
    const rows = await response.json();
    const mapped = rows.map((row) =>
      row.id === "archive-resolution-117"
        ? {
            ...row,
            number: "221-2026",
            date_approved: "2026-10-19",
            title:
              "A RESOLUTION EXPRESSING THE DEEPEST SYMPATHY AND CONDOLENCES",
            summary: "Published text for the Preview PDF test resolution.",
            pdf_url: "https://records.example.test/original-221.pdf",
          }
        : row,
    );
    return new Response(JSON.stringify(mapped), {
      status: response.status,
      headers: response.headers,
    });
  };
}
