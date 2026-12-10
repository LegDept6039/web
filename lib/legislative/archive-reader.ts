import {
  archivePdfUrl,
  expectedArchiveDocumentPath,
  type ArchiveEnvironment,
} from "./archive-path";

/** Public records can discover a numbered PDF without changing their CMS row. */
export async function publicArchivePdfUrl(
  path: unknown,
  collection: "ordinances" | "resolutions",
  year: number,
  reference: string,
  environment: ArchiveEnvironment,
  fetcher: typeof fetch = fetch,
): Promise<string | undefined> {
  // Keep explicit attachments authoritative, including during a NAS outage.
  if (path !== undefined && path !== null && path !== "")
    return archivePdfUrl(path, collection, year, environment);

  try {
    const url = archivePdfUrl(
      expectedArchiveDocumentPath(collection, year, reference),
      collection,
      year,
      environment,
    );
    if (!url) return undefined;

    // Probe only the configured public reader; no upload credentials are used.
    const response = await fetcher(url, {
      method: "HEAD",
      headers: { Accept: "application/pdf" },
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(3_000),
    });
    const contentType = response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase();
    return response.status === 200 && contentType === "application/pdf"
      ? url
      : undefined;
  } catch {
    // Missing files and reader outages retain the record's existing fallback.
    return undefined;
  }
}
