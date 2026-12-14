"use client";
import { useEffect, useRef, useState } from "react";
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
  enabled?: boolean;
  identity?: string;
  choiceIdentity?: string;
  inspect: () => Promise<ArchiveInspection>;
};

export type ArchiveAttachmentReadiness = {
  ready: boolean;
  message: string;
  destination: string;
};

type ArchiveControlsProps = {
  archive: ArchiveAttachment;
  destination: string;
  destinationError: string;
  hasCurrentAttachment: boolean;
  selectedName: string;
  onReadinessChange?: (state: ArchiveAttachmentReadiness) => void;
};

function ArchivePdfChoice(props: ArchiveControlsProps) {
  const [keepCurrent, setKeepCurrent] = useState(false);
  // A failed Save refreshes the file revision, but must not discard an
  // explicit choice to keep (or omit) the attachment for this same record.
  return (
    <ArchivePdfControls
      key={props.archive.identity || ""}
      {...props}
      keepCurrent={keepCurrent}
      onKeepCurrentChange={setKeepCurrent}
    />
  );
}

function ArchivePdfControls({
  archive,
  destination,
  destinationError,
  hasCurrentAttachment,
  selectedName,
  onReadinessChange,
  keepCurrent,
  onKeepCurrentChange,
}: ArchiveControlsProps & {
  keepCurrent: boolean;
  onKeepCurrentChange: (keep: boolean) => void;
}) {
  const [inspection, setInspection] = useState<ArchiveInspection>();
  const [checkError, setCheckError] = useState("");
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inspect = useRef(archive.inspect);
  const reportReadiness = useRef(onReadinessChange);
  const enabled = archive.enabled !== false;
  const keepAttachment = keepCurrent && !selectedName;
  // ContentForm supplies an inline function. Updating it must not restart a
  // successful check or create a check/render loop.
  useEffect(() => {
    inspect.current = archive.inspect;
    reportReadiness.current = onReadinessChange;
  }, [archive.inspect, onReadinessChange]);
  useEffect(() => {
    if (!enabled || !destination) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await inspect.current();
        if (!active) return;
        if (result.error) throw new Error(result.error);
        if (result.path !== destination || typeof result.exists !== "boolean")
          throw new Error(
            "The archive PDF could not be checked. Retry the check.",
          );
        if (result.exists && !/^[a-f0-9]{64}$/.test(result.revision || ""))
          throw new Error(
            "The existing PDF version could not be checked. Retry the check.",
          );
        setInspection(result);
      } catch (error) {
        if (!active) return;
        setCheckError(
          error instanceof Error
            ? error.message
            : "Unable to check the archive PDF.",
        );
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, destination, enabled]);
  const existingPdf = inspection?.path === destination && inspection.exists;
  const checking =
    enabled && Boolean(destination) && !inspection && !checkError;
  const needsConfirmation =
    enabled && Boolean(existingPdf && selectedName && !replaceConfirmed);
  const status =
    !enabled || keepAttachment
      ? "ready"
      : !destination
        ? "invalid"
        : checkError
          ? "error"
          : checking
            ? "checking"
            : needsConfirmation
              ? "confirmation"
              : "ready";
  const ready = status === "ready";
  const operation =
    !enabled || keepAttachment || !ready
      ? "keep"
      : selectedName
        ? "upload"
        : existingPdf && archive.currentPath !== destination
          ? "link"
          : "keep";
  const message = !enabled
    ? ""
    : keepAttachment
      ? hasCurrentAttachment
        ? `${checkError ? `Archive check failed: ${checkError} ` : checking ? "Checking archive PDF... " : ""}The current attachment will be kept on Save record.`
        : "No archive PDF will be attached on Save record."
      : !destination
        ? destinationError
        : checkError
          ? checkError
          : checking
            ? "Checking archive PDF..."
            : needsConfirmation
              ? "Existing archive PDF found. Confirm replacement before saving, or remove the selected PDF to use the existing file."
              : selectedName
                ? `${existingPdf ? "Existing archive PDF found. " : "No PDF exists at this destination. "}The selected PDF will be saved to Synology on Save record.`
                : existingPdf
                  ? archive.currentPath === destination
                    ? "Existing archive PDF found. The current attachment will be kept."
                    : "Existing archive PDF found. Save record will attach it."
                  : "No PDF exists at this destination. Choose a PDF above to upload, or save to keep the current attachment.";
  const canKeepCurrent = enabled && hasCurrentAttachment && !selectedName;
  const canSaveWithout =
    enabled &&
    !hasCurrentAttachment &&
    !selectedName &&
    (!destination || Boolean(checkError) || keepAttachment);
  const showKeepCurrent =
    canKeepCurrent &&
    (!destination ||
      keepCurrent ||
      checking ||
      Boolean(checkError) ||
      (existingPdf && archive.currentPath !== destination));
  useEffect(() => {
    reportReadiness.current?.({ ready, message, destination });
  }, [ready, message, destination]);
  return (
    <div>
      <input type="hidden" name="archive_check_status" value={status} />
      <input type="hidden" name="archive_operation" value={operation} />
      <input
        type="hidden"
        name="archive_checked_path"
        value={
          ready &&
          existingPdf &&
          (operation === "link" || (operation === "upload" && replaceConfirmed))
            ? destination
            : ""
        }
      />
      <input
        type="hidden"
        name="archive_replace_revision"
        value={
          ready && operation === "upload" && existingPdf && replaceConfirmed
            ? inspection?.revision || ""
            : ""
        }
      />
      {destination && (
        <>
          <p className="staff-note">Destination PDF</p>
          <output className="staff-derived-value" aria-label="Destination PDF">
            {destination}
          </output>
          <p className="staff-note">
            {selectedName
              ? `On Save record, ${selectedName} will be saved to Synology using this filename.`
              : archive.collection === "minutes" ||
                  archive.collection === "agenda"
                ? "The document type and date determine the filename. An existing PDF at this path can be attached on Save record."
                : "The document type, number and year determine the filename. An existing PDF at this path can be attached on Save record."}
          </p>
        </>
      )}
      {enabled && (
        <p
          className="staff-note"
          role={checkError && !keepAttachment ? "alert" : "status"}
        >
          {message}
        </p>
      )}
      {checkError && (
        <button
          type="button"
          className="button staff-secondary-button"
          onClick={() => {
            setCheckError("");
            setInspection(undefined);
            setReplaceConfirmed(false);
            setAttempt((value) => value + 1);
          }}
        >
          Retry archive check
        </button>
      )}
      {(showKeepCurrent || canSaveWithout) && (
        <label>
          <input
            type="checkbox"
            checked={keepCurrent}
            onChange={(event) => onKeepCurrentChange(event.target.checked)}
          />
          {hasCurrentAttachment
            ? "Keep current attachment"
            : "Save without an archive PDF"}
        </label>
      )}
      {enabled && existingPdf && selectedName && inspection?.revision && (
        <>
          <label>
            <input
              type="checkbox"
              checked={replaceConfirmed}
              onChange={(event) => setReplaceConfirmed(event.target.checked)}
            />
            I confirm replacing the existing {destination} with {selectedName}.
          </label>
        </>
      )}
    </div>
  );
}

export function PdfAttachment({
  url,
  privateDraft = false,
  archive,
  onFileChange,
  onReadinessChange,
}: {
  url: string;
  privateDraft?: boolean;
  archive?: ArchiveAttachment;
  onFileChange?: (file?: File) => void;
  onReadinessChange?: (state: ArchiveAttachmentReadiness) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [selection, setSelection] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const reportReadiness = useRef(onReadinessChange);
  useEffect(() => {
    reportReadiness.current = onReadinessChange;
  }, [onReadinessChange]);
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
  const archiveEnabled = archive?.enabled !== false;
  const hasArchive = Boolean(archive);
  useEffect(() => {
    if (!hasArchive)
      reportReadiness.current?.({
        ready: true,
        message: "",
        destination: "",
      });
  }, [hasArchive]);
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
      {archive && name && (
        <button
          type="button"
          className="button staff-secondary-button"
          onClick={() => {
            if (picker.current) picker.current.value = "";
            setName("");
            setSelection((value) => value + 1);
            onFileChange?.(undefined);
          }}
        >
          Remove selected PDF
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {archive && (
        <ArchivePdfChoice
          key={JSON.stringify([
            destination,
            archive.collection,
            archive.year,
            archive.reference,
            archive.choiceIdentity ?? archive.identity ?? "",
            archive.currentPath,
            Boolean(archive.currentPath || url),
            selection,
            archiveEnabled,
          ])}
          archive={archive}
          destination={destination}
          destinationError={destinationError}
          hasCurrentAttachment={Boolean(archive.currentPath || url)}
          selectedName={name}
          onReadinessChange={onReadinessChange}
        />
      )}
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
          "Save record attaches the existing archive PDF, or uploads the PDF you select. If no PDF is found or selected, the current attachment is kept. Archive PDFs are publicly readable only while their records are published."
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
