import { notFound } from "next/navigation";
import { getResolution } from "@/lib/legislative/resolution-archive-server";
import { parseResolutionReturnTo } from "@/lib/legislative/resolution-archive";
import { DocumentDetail } from "@/components/legislative/DocumentDetail";
import { resolutionPreviewPdfUrl } from "@/lib/legislative/preview-pdf";
import {
  isArchivePdfAvailable,
  publicArchivePdfUrl,
} from "@/lib/legislative/archive-reader";
import { archiveBaseUrl } from "@/lib/legislative/archive-path";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = await getResolution(id);
  return { title: doc?.title ?? "Record not found" };
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { id } = await params;
  const [doc, query] = await Promise.all([getResolution(id), searchParams]);
  if (!doc) notFound();
  const environment = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
  };
  const selectedArchiveUrl = await publicArchivePdfUrl(
    doc.archivePath,
    "resolutions",
    doc.year,
    doc.number,
    environment,
  );
  // Automatic matches are already checked. Explicit bindings keep their own
  // filename, but an unavailable PDF must not leave a broken embedded viewer.
  const archiveUrl =
    selectedArchiveUrl && doc.archivePath
      ? (await isArchivePdfAvailable(selectedArchiveUrl))
        ? selectedArchiveUrl
        : undefined
      : selectedArchiveUrl;
  const previewPdfUrl =
    archiveUrl ??
    resolutionPreviewPdfUrl(doc, {
      VERCEL_ENV: process.env.VERCEL_ENV,
      ARCHIVE_TEST_PDF_URL: process.env.ARCHIVE_TEST_PDF_URL,
    });
  return (
    <DocumentDetail
      document={doc}
      kind="resolutions"
      previewPdfUrl={previewPdfUrl}
      pdfUnavailable={Boolean(archiveBaseUrl(environment)) && !previewPdfUrl}
      backHref={parseResolutionReturnTo(
        typeof query.returnTo === "string" ? query.returnTo : undefined,
      )}
    />
  );
}
