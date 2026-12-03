import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import type { LegislativeDocument } from "@/types";
import { PageHero } from "@/components/shared/ui";
import { RecordBody } from "@/components/legislative/RecordBody";
import { formatDate } from "@/lib/utils";
export function DocumentDetail({
  document: d,
  kind,
  previewPdfUrl,
  backHref,
}: {
  document: LegislativeDocument;
  kind: "ordinances" | "resolutions";
  previewPdfUrl?: string;
  backHref?: string;
}) {
  const label = kind === "ordinances" ? "Ordinance" : "Resolution";
  const number = d.number.trim();
  const numberWithYear = number.endsWith(`-${d.year}`)
    ? number
    : `${number}-${d.year}`;
  return (
    <div className="legislative-record-page">
      <PageHero
        title={`${label} No. ${numberWithYear}`}
        description={d.title}
        eyebrow="LEGISLATIVE RECORD"
      />
      <div className="container legislative-record-content">
        <article className="record-detail">
          <dl aria-label="Record details">
            <div>
              <dt>Date approved</dt>
              <dd>{formatDate(d.dateApproved)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{d.status}</dd>
            </div>
            <div>
              <dt>
                {d.approvalMode === "mass_motion"
                  ? "Approval method"
                  : "Author"}
              </dt>
              <dd>
                {d.approvalMode === "mass_motion" ? "Mass motion" : d.author}
              </dd>
            </div>
            {d.approvalMode !== "mass_motion" && d.coAuthor && (
              <div>
                <dt>Co-author</dt>
                <dd>{d.coAuthor}</dd>
              </div>
            )}
            {d.committeeName && (
              <div>
                <dt>Category</dt>
                <dd>{d.committeeName}</dd>
              </div>
            )}
            {d.sessionName && (
              <div>
                <dt>Session</dt>
                <dd>
                  {d.sessionId ? (
                    <Link
                      className="text-link"
                      href={`/legislative/sessions/${encodeURIComponent(d.sessionId)}`}
                    >
                      {d.sessionName}
                    </Link>
                  ) : (
                    d.sessionName
                  )}
                </dd>
              </div>
            )}
          </dl>
          {previewPdfUrl && (
            <div className="record-pdf-preview">
              <a
                className="text-link"
                href={previewPdfUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open PDF in new tab
              </a>
              <p className="meta">
                If the embedded PDF is blank on your phone, open it in a new
                tab.
              </p>
              <iframe
                src={previewPdfUrl}
                title={`${label} No. ${numberWithYear} PDF`}
                referrerPolicy="no-referrer"
              />
            </div>
          )}
          <section className="record-body" aria-labelledby="record-body-title">
            <h2 id="record-body-title">Body</h2>
            <RecordBody key={d.id} text={d.summary} />
          </section>
          <section
            className="record-attachment"
            aria-labelledby="record-attachment-title"
          >
            <FileText size={24} aria-hidden="true" />
            <div>
              <h2 id="record-attachment-title">Document Attachment</h2>
              {d.pdfUrl || previewPdfUrl ? (
                <a
                  className="text-link"
                  href={d.pdfUrl || previewPdfUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  View PDF document
                </a>
              ) : (
                <p>
                  The official PDF has not been supplied. A verified document
                  link will appear here when published by the municipality.
                </p>
              )}
            </div>
          </section>
          <Link className="text-link" href={backHref || `/legislative/${kind}`}>
            <ArrowLeft size={16} />
            Back to {kind}
          </Link>
        </article>
      </div>
    </div>
  );
}
