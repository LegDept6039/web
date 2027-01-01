import Link from "next/link";
import { notFound } from "next/navigation";
import { getCollection } from "@/lib/content/repository";
import { PageHero } from "@/components/shared/ui";
import { ArchivePdfViewer } from "@/components/legislative/ArchivePdfViewer";
import { archiveDateYear, archivePdfUrl } from "@/lib/legislative/archive-path";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const d = (
    await getCollection("documents", { id, content_scope: "legislative" }, 1)
  )[0];
  if (!d) notFound();
  const year = archiveDateYear(d.date);
  const archiveUrl =
    year && (d.documentType === "agenda" || d.documentType === "minutes")
      ? archivePdfUrl(d.archivePath, d.documentType, year, {
          VERCEL_ENV: process.env.VERCEL_ENV,
          ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
        })
      : undefined;
  const session = d.sessionId
    ? (
        await getCollection("sessions", {
          id: d.sessionId,
          content_scope: "legislative",
        })
      )[0]
    : undefined;
  return (
    <>
      <PageHero
        eyebrow="LEGISLATIVE DOCUMENT"
        title={d.title}
        description={d.date}
      />
      <article className="container section">
        <div className="article">
          {session && (
            <p>
              Session:{" "}
              <Link
                className="text-link"
                href={`/legislative/sessions/${encodeURIComponent(session.id)}`}
              >
                {session.name || `${session.number} ${session.type}`}
              </Link>
            </p>
          )}
          <p className="whitespace-pre-wrap">{d.description}</p>
          {archiveUrl && (
            <ArchivePdfViewer url={archiveUrl} title={`${d.title} PDF`} />
          )}
          {d.fileUrl && (
            <p>
              <a href={d.fileUrl} target="_blank" rel="noreferrer">
                View attachment
              </a>
            </p>
          )}
          <Link href="/legislative/documents">Back to documents</Link>
        </div>
      </article>
    </>
  );
}
