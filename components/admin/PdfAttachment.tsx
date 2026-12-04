"use client";
import { useRef, useState } from "react";
import { PDF_LIMIT } from "@/lib/admin/document-pdf-validation";
import {
  expectedArchiveDocumentPath,
  type ArchiveDocumentCollection,
} from "@/lib/legislative/archive-path";

type ArchiveInspection = {
  path?: string;
  exists?: boolean;
  revision?: string;
  error?: string;
};

type ArchiveAttachment = {
  collection: ArchiveDocumentCollection;
  reference: string;
  year: string;
  currentPath: string;
  inspect: () => Promise<ArchiveInspection>;
};

function ArchivePdfControls({
  archive,
  destination,
  selectedName,
  onLinkExisting,
}: {
  archive: ArchiveAttachment;
  destination: string;
  selectedName: string;
  onLinkExisting: () => void;
}) {
  const [inspection, setInspection] = useState<ArchiveInspection>();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [linkExisting, setLinkExisting] = useState(false);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const operation = linkExisting ? "link" : selectedName ? "upload" : "keep";
  const existingPdf = inspection?.path === destination && inspection.exists;
  return (
    <div>
      <input type="hidden" name="archive_operation" value={operation} />
      <input
        type="hidden"
        name="archive_checked_path"
        value={
          existingPdf && (linkExisting || replaceConfirmed) ? destination : ""
        }
      />
      <input
        type="hidden"
        name="archive_replace_revision"
        value={
          existingPdf && replaceConfirmed ? inspection?.revision || "" : ""
        }
      />
      <p className="staff-note">Destination PDF</p>
      <output className="staff-derived-value" aria-label="Destination PDF">
        {destination}
      </output>
      <p className="staff-note">
        {selectedName
          ? `On Save record, ${selectedName} will be saved to Synology using this filename.`
          : archive.collection === "minutes" || archive.collection === "agenda"
            ? "The document type and date determine the filename. You can link a PDF already stored at this path."
            : "The document type, number and year determine the filename. You can link a PDF already stored at this path."}
      </p>
      <button
        type="button"
        className="button staff-secondary-button"
        disabled={checking}
        onClick={async () => {
          setChecking(true);
          setCheckError("");
          setReplaceConfirmed(false);
          setLinkExisting(false);
          try {
            const result = await archive.inspect();
            if (result.error) throw new Error(result.error);
            if (result.path !== destination)
              throw new Error("The PDF destination changed. Check it again.");
            setInspection(result);
          } catch (error) {
            setInspection(undefined);
            setCheckError(
              error instanceof Error
                ? error.message
                : "Unable to check the archive PDF.",
            );
          } finally {
            setChecking(false);
          }
        }}
      >
        {checking
          ? "Checking archive PDF..."
          : "Check for existing archive PDF"}
      </button>
      {checkError && <p role="alert">{checkError}</p>}
      {inspection?.path === destination && inspection.exists === false && (
        <p className="staff-note" role="status">
          No PDF exists at this destination. Choose a PDF above, then save the
          record.
        </p>
      )}
      {existingPdf && (
        <>
          <p className="staff-note" role="status">
            A PDF already exists at this destination.
          </p>
          <button
            type="button"
            className="button staff-secondary-button"
            disabled={linkExisting}
            onClick={() => {
              onLinkExisting();
              setReplaceConfirmed(false);
              setLinkExisting(true);
            }}
          >
            Link existing archive PDF
          </button>
          {selectedName && !linkExisting && inspection?.revision && (
            <label>
              <input
                type="checkbox"
                checked={replaceConfirmed}
                onChange={(event) => setReplaceConfirmed(event.target.checked)}
              />
              I confirm replacing the existing {destination} with {selectedName}
              .
            </label>
          )}
        </>
      )}
      {linkExisting && (
        <p className="staff-note" role="status">
          The existing PDF will be linked when you save the record.{" "}
          <button type="button" onClick={() => setLinkExisting(false)}>
            Keep current attachment instead
          </button>
        </p>
      )}
    </div>
  );
}

export function PdfAttachment({
  url,
  privateDraft = false,
  archive,
  onFileChange,
}: {
  url: string;
  privateDraft?: boolean;
  archive?: ArchiveAttachment;
  onFileChange?: (file?: File) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [selection, setSelection] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  let destination = "";
  let destinationError = "";
  if (archive) {
    try {
      destination = expectedArchiveDocumentPath(
        archive.collection,
        Number(archive.year),
        archive.reference,
      );
    } catch (error) {
      destinationError =
        error instanceof Error
          ? error.message
          : "Check the document date or number and year.";
    }
  }
  return (
    <div>
      <label>
        PDF attachment (optional, up to 10 MB)
        <input
          ref={picker}
          aria-label="PDF attachment"
          type="file"
          name="document_pdf"
          accept="application/pdf,.pdf"
          onChange={(event) => {
            const file = event.target.files?.[0];
            setError("");
            setSelection((value) => value + 1);
            if (
              file &&
              (!file.size ||
                file.size > PDF_LIMIT ||
                file.type !== "application/pdf")
            ) {
              event.target.value = "";
              setName("");
              setError("Choose a PDF up to 10 MB.");
              onFileChange?.(undefined);
            } else {
              setName(file?.name || "");
              onFileChange?.(file);
            }
          }}
        />
      </label>
      {name && <p className="staff-note">Selected PDF: {name}</p>}
      {error && <p role="alert">{error}</p>}
      {archive &&
        (destination ? (
          <ArchivePdfControls
            key={`${destination}:${selection}`}
            archive={archive}
            destination={destination}
            selectedName={name}
            onLinkExisting={() => {
              if (picker.current) picker.current.value = "";
              setName("");
              onFileChange?.(undefined);
            }}
          />
        ) : (
          <>
            <input
              type="hidden"
              name="archive_operation"
              value={name ? "upload" : "keep"}
            />
            <p className="staff-note" role="status">
              {destinationError}
            </p>
          </>
        ))}
      {archive?.currentPath && (
        <p className="staff-note">Current archive PDF: {archive.currentPath}</p>
      )}
      {url && (
        <p>
          <a href={url} target="_blank" rel="noreferrer">
            View current PDF
          </a>
        </p>
      )}
      <p className="staff-note">
        {archive ? (
          "Leave the picker empty to keep the current attachment. Archive PDFs are publicly readable only while their records are published."
        ) : (
          <>
            {url
              ? "Choose a file to replace the current PDF, or leave this empty to keep it. "
              : ""}
            {privateDraft
              ? "A PDF is required to publish. Draft attachments remain private."
              : "The attachment will be publicly available when saved."}
          </>
        )}
      </p>
    </div>
  );
}
