import { readContentConfig } from "@/lib/content/config";
import {
  archiveBaseUrl,
  parseArchivePath,
} from "@/lib/legislative/archive-path";
import { readPublishedArchiveAttachment } from "@/lib/legislative/archive-publication";

const headers = {
  "Cache-Control": "no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/** A public allow/deny check, not a PDF proxy or a staff/preview data endpoint. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const values = query.getAll("path");
  const path = values.length === 1 ? parseArchivePath(values[0]) : undefined;
  const environment = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
  };
  if (
    !archiveBaseUrl(environment) ||
    !path ||
    [...query.keys()].some((key) => key !== "path")
  )
    return Response.json({ published: false }, { status: 404, headers });
  try {
    const config = readContentConfig(process.env);
    if (config.source !== "supabase")
      throw new Error("Archive checks require the public database.");
    const published = await readPublishedArchiveAttachment(
      path.path,
      config.supabase,
    );
    return Response.json(
      published ? { published: true, path: path.path } : { published: false },
      { status: published ? 200 : 404, headers },
    );
  } catch {
    return Response.json({ published: false }, { status: 503, headers });
  }
}
