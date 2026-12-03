import { notFound } from "next/navigation";
import { getResolutions } from "@/lib/api";
import { DocumentDetail } from "@/components/legislative/DocumentDetail";
import type { Resolution } from "@/types";

function archivePreviewPdfUrl(doc: Resolution) {
  // The import uses a generated ID. Match RN2212026.pdf to its published record.
  if (
    process.env.VERCEL_ENV !== "preview" ||
    doc.contentScope !== "legislative" ||
    doc.number.trim() !== "221-2026" ||
    doc.dateApproved !== "2026-10-19"
  ) {
    return undefined;
  }

  const source = process.env.ARCHIVE_TEST_PDF_URL?.trim();
  if (!source) return undefined;

  try {
    const url = new URL(source);
    if (url.protocol === "https:" && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = (await getResolutions()).find((d) => d.id === id);
  return { title: doc?.title ?? "Record not found" };
}
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = (await getResolutions()).find((d) => d.id === id);
  if (!doc) notFound();
  return (
    <DocumentDetail
      document={doc}
      kind="resolutions"
      previewPdfUrl={archivePreviewPdfUrl(doc)}
    />
  );
}
