import Link from "next/link";
import { notFound } from "next/navigation";
import { officeContext, contentAllowed } from "@/lib/offices/server";
import { collectionName } from "@/lib/admin/content";
import { definitions } from "@/lib/content/schema";
import { isDocumentCollection } from "@/lib/legislative/config";
import { legislativeOptions } from "@/lib/legislative/server";
import { archivePdfUrl } from "@/lib/legislative/archive-path";
import { formatDate } from "@/lib/utils";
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
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (
    error ||
    !r ||
    r.content_scope !== "legislative" ||
    !r.published ||
    !contentAllowed(context, collection, r, "read")
  )
    notFound();
  const options = await legislativeOptions(context, r.office_id);
  const official = (id: string) =>
    options.officials.find((o) => o.id === id)?.name;
  const coauthors =
    r.approval_mode === "mass_motion"
      ? []
      : [
          ...new Set(
            [
              r.co_author_id
                ? official(r.co_author_id)
                : r.author_id
                  ? null
                  : r.co_author,
              r.co_author_2_id ? official(r.co_author_2_id) : null,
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
                ? official(r.author_id)
                : r.author,
          ],
          ["Co-author", coauthors[0]],
          ["Second co-author", coauthors[1]],
          [
            "Category",
            options.committees.find((o) => o.id === r.committee_id)?.name,
          ],
          [
            "Session",
            options.sessions.find((o) => o.id === r.session_id)?.name,
          ],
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
