import { notFound } from "next/navigation";
import { getResolution } from "@/lib/legislative/resolution-archive-server";
import { parseResolutionReturnTo } from "@/lib/legislative/resolution-archive";
import { DocumentDetail } from "@/components/legislative/DocumentDetail";
import { resolutionPreviewPdfUrl } from "@/lib/legislative/preview-pdf";
import { publicArchivePdfUrl } from "@/lib/legislative/archive-reader";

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
  const archiveUrl = await publicArchivePdfUrl(
    doc.archivePath,
    "resolutions",
    doc.year,
    doc.number,
    {
      VERCEL_ENV: process.env.VERCEL_ENV,
      ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
    },
  );
  return (
    <DocumentDetail
      document={doc}
      kind="resolutions"
      previewPdfUrl={
        archiveUrl ??
        resolutionPreviewPdfUrl(doc, {
          VERCEL_ENV: process.env.VERCEL_ENV,
          ARCHIVE_TEST_PDF_URL: process.env.ARCHIVE_TEST_PDF_URL,
        })
      }
      backHref={parseResolutionReturnTo(
        typeof query.returnTo === "string" ? query.returnTo : undefined,
      )}
    />
  );
}
