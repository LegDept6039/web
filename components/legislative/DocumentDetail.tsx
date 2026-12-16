import Link from "next/link";
import { ArrowLeft, FileText, FileWarning } from "lucide-react";
import type { LegislativeDocument } from "@/types";
import { PageHero } from "@/components/shared/ui";
import { RecordBody } from "@/components/legislative/RecordBody";
import { ArchivePdfViewer } from "@/components/legislative/ArchivePdfViewer";
import { formatDate } from "@/lib/utils";
import { documentNumberForDisplay } from "@/lib/legislative/document-number";
import { documentCoauthorNames } from "@/lib/legislative/document-authorship";
export function DocumentDetail({
  document: d,
  kind,
  previewPdfUrl,
  pdfUnavailable = false,
  backHref,
}: {
  document: LegislativeDocument;
  kind: "ordinances" | "resolutions";
  previewPdfUrl?: string;
  pdfUnavailable?: boolean;
  backHref?: string;
}) {
  const label = kind === "ordinances" ? "Ordinance" : "Resolution";
  const numberWithYear = documentNumberForDisplay(d.number, d.year);
  const coauthors = documentCoauthorNames(d);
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
            {coauthors.map((name, index) => (
              <div key={name}>
                <dt>{index === 0 ? "Co-author" : "Second co-author"}</dt>
                <dd>{name}</dd>
              </div>
            ))}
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
          {previewPdfUrl ? (
            <ArchivePdfViewer
              url={previewPdfUrl}
              title={`${label} No. ${numberWithYear} PDF`}
            />
          ) : kind === "resolutions" ? (
            <div className="record-pdf-fallback">
              {(pdfUnavailable || !d.pdfUrl) && (
                <p className="record-pdf-error" role="status">
                  <FileWarning size={22} aria-hidden="true" />
                  PDF not found
                </p>
              )}
              {d.pdfUrl && (
                <a
                  className="text-link"
                  href={d.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open PDF in new tab
                </a>
              )}
            </div>
          ) : null}
          <section className="record-body" aria-labelledby="record-body-title">
            <h2 id="record-body-title">Body</h2>
            <RecordBody key={d.id} text={d.summary} />
          </section>
          {kind === "ordinances" && (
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
          )}
          <Link className="text-link" href={backHref || `/legislative/${kind}`}>
            <ArrowLeft size={16} />
            Back to {kind}
          </Link>
        </article>
      </div>
    </div>
  );
}
