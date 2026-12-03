import { notFound } from "next/navigation";
import { getOrdinances } from "@/lib/api";
import { DocumentDetail } from "@/components/legislative/DocumentDetail";
import { archivePdfUrl } from "@/lib/legislative/archive-path";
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
  return (
    <DocumentDetail
      document={doc}
      kind="ordinances"
      previewPdfUrl={
        doc.contentScope === "legislative"
          ? archivePdfUrl(doc.archivePath, "ordinances", doc.year, {
              VERCEL_ENV: process.env.VERCEL_ENV,
              ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
            })
          : undefined
      }
    />
  );
}
