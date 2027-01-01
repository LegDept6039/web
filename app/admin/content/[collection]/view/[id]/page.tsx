import Link from "next/link";
import { notFound } from "next/navigation";
import { officeContext, contentAllowed } from "@/lib/offices/server";
import { collectionName } from "@/lib/admin/content";
import { definitions } from "@/lib/content/schema";
import { isDocumentCollection } from "@/lib/legislative/config";
import { archivePdfUrl } from "@/lib/legislative/archive-path";
import { formatDate } from "@/lib/utils";
type DocumentView = Record<string, unknown> & {
  office_id: string;
  content_scope: string;
  published: boolean;
  title: string;
  number: string;
  date_approved: string;
  date: string;
  archive_path?: string;
  year: number;
  co_author?: string;
  author?: string;
  summary?: string;
  description?: string;
  pdf_url?: string;
  file_url?: string;
};
export default async function Page({
  params,
}: {
  params: Promise<{ collection: string; id: string }>;
}) {
  const { collection: name, id } = await params;
  const collection = collectionName(name);
  if (!collection || !isDocumentCollection(collection)) notFound();
  const context = await officeContext();
  const { data: r, error } = await context.client
    .from(definitions[collection].table)
    .select(
      collection === "documents"
        ? "*,session_record:sessions!session_id(name)"
        : "*,author_record:officials!author_id(name),co_author_record:officials!co_author_id(name),co_author_2_record:officials!co_author_2_id(name),committee_record:committees!committee_id(name),session_record:sessions!session_id(name)",
    )
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<DocumentView, { merge: false }>();
  if (
    error ||
    !r ||
    r.content_scope !== "legislative" ||
    !r.published ||
    !contentAllowed(context, collection, r, "read")
  )
    notFound();
  const relatedName = (record: unknown) =>
    record && typeof record === "object" && "name" in record
      ? String(record.name || "")
      : undefined;
  const coauthors =
    r.approval_mode === "mass_motion"
      ? []
      : [
          ...new Set(
            [
              r.co_author_id
                ? relatedName(r.co_author_record)
                : r.author_id
                  ? null
                  : r.co_author,
              r.co_author_2_id ? relatedName(r.co_author_2_record) : null,
            ].filter(Boolean),
          ),
        ];
  const archiveUrl =
    collection === "ordinances" || collection === "resolutions"
      ? archivePdfUrl(r.archive_path, collection, r.year, {
          VERCEL_ENV: process.env.VERCEL_ENV,
          ARCHIVE_BASE_URL: process.env.ARCHIVE_BASE_URL,
        })
      : undefined;
  return (
    <article className="staff-card">
      <h1>{r.title}</h1>
      <dl>
        {[
          ["Document number", r.number],
          ["Date", formatDate(r.date_approved || r.date)],
          ["Year", r.year],
          ["Archive PDF path", r.archive_path],
          [
            "Approval method",
            r.approval_mode === "mass_motion" ? "Mass motion" : null,
          ],
          [
            "Author",
            r.approval_mode === "mass_motion"
              ? null
              : r.author_id
                ? relatedName(r.author_record)
                : r.author,
          ],
          ["Co-author", coauthors[0]],
          ["Second co-author", coauthors[1]],
          ["Category", relatedName(r.committee_record)],
          ["Session", relatedName(r.session_record)],
        ]
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label}>
              <dt>
                <strong>{label}</strong>
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <h2>Body</h2>
      <p className="legislative-record-body">{r.summary || r.description}</p>
      {(r.pdf_url || r.file_url) && (
        <p>
          <a href={r.pdf_url || r.file_url} target="_blank" rel="noreferrer">
            View PDF attachment
          </a>
        </p>
      )}
      {archiveUrl && (
        <p>
          <a href={archiveUrl} target="_blank" rel="noreferrer">
            Open archive PDF in new tab
          </a>
        </p>
      )}
      <div className="staff-nav">
        <Link href={`/admin/content/${collection}?office=${r.office_id}`}>
          Back to documents
        </Link>
        {contentAllowed(context, collection, r, "write") && (
          <Link
            href={`/admin/content/${collection}/edit/${id}?office=${r.office_id}`}
          >
            Edit document
          </Link>
        )}
      </div>
    </article>
  );
}
