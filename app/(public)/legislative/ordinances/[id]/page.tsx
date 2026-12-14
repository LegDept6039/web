import { notFound } from "next/navigation";
import { getOrdinances } from "@/lib/api";
import { DocumentDetail } from "@/components/legislative/DocumentDetail";
import { publicArchivePdfUrl } from "@/lib/legislative/archive-reader";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = (await getOrdinances()).find((d) => d.id === id);
  return { title: doc?.title ?? "Record not found" };
}
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = (await getOrdinances()).find((d) => d.id === id);
  if (!doc) notFound();
  const archiveUrl =
    doc.contentScope === "legislative"
      ? await publicArchivePdfUrl(
          doc.archivePath,
          "ordinances",
          doc.year,
          doc.number,
          {
            VERCEL_ENV: process.env.VERCEL_ENV,
            ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
          },
        )
      : undefined;
  return (
    <DocumentDetail
      document={doc}
      kind="ordinances"
      previewPdfUrl={archiveUrl}
    />
  );
}
