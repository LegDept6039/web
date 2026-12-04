import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { archiveUploadConfig } from "@/lib/legislative/archive-upload-config";
import {
  archiveService,
  ArchiveServiceError,
} from "@/lib/legislative/archive-upload-protocol";
import {
  expectedArchiveDocumentPath,
  type ArchiveDocumentCollection,
} from "@/lib/legislative/archive-path";
import {
  documentPdfPrefix,
  validDocumentPdfPath,
  validateDocumentPdf,
} from "./document-pdf-validation";

export function configuredArchiveService() {
  const config = archiveUploadConfig(process.env);
  if (!config)
    throw new Error(
      "Archive uploads are not configured for this deployment. Your previous attachment has been kept.",
    );
  return archiveService(config);
}

export function archiveAttachmentOperation(form: FormData) {
  const keys = [
    "archive_operation",
    "archive_checked_path",
    "archive_replace_revision",
  ];
  if (keys.some((key) => form.getAll(key).length > 1))
    throw new Error("Choose one PDF attachment operation.");
  const operation = String(form.get("archive_operation") || "keep");
  if (!["keep", "link", "upload"].includes(operation))
    throw new Error("Choose a valid PDF attachment operation.");
  return operation as "keep" | "link" | "upload";
}

/** Called only after live staff ownership, role, term and relation checks. */
export async function prepareArchiveAttachment(
  client: SupabaseClient,
  userId: string,
  officeId: string,
  collection: ArchiveDocumentCollection,
  row: Record<string, unknown>,
  form: FormData,
) {
  const operation = archiveAttachmentOperation(form);
  if (operation === "keep") return undefined;
  const path = expectedArchiveDocumentPath(
    collection,
    Number(row.year),
    String(row.number),
  );
  const service = configuredArchiveService();
  const current = await service.inspect(path);
  const checkedPath = String(form.get("archive_checked_path") || "");
  const confirmed = String(form.get("archive_replace_revision") || "");
  if (operation === "link") {
    if (!current.exists)
      throw new Error(
        "The expected PDF is not on Synology. Select a PDF to upload instead.",
      );
    if (checkedPath !== path)
      throw new Error("Check the existing archive PDF before linking it.");
    return {
      path,
      uploadId: undefined,
      rollback: async () => {},
      finalize: async () => {},
    };
  }
  if (
    current.exists &&
    (checkedPath !== path || confirmed !== current.revision)
  )
    throw new Error(
      "This PDF already exists on Synology. Check the existing file and explicitly confirm replacement, or link it without uploading.",
    );
  const stagedPath = String(form.get("document_upload_path") || "");
  if (
    !validDocumentPdfPath(
      stagedPath,
      documentPdfPrefix(officeId, userId, collection),
    )
  )
    throw new Error("Select the PDF again before saving.");
  const staging = client.storage.from("municipal-document-staging");
  const { data, error } = await staging.download(stagedPath);
  if (error || !data)
    throw new Error(
      "The selected PDF upload is unavailable. Select it again and retry.",
    );
  const uploadId = crypto.randomUUID();
  let receipt: Awaited<ReturnType<typeof service.stage>> | undefined;
  try {
    const bytes = await validateDocumentPdf(data);
    receipt = await service.stage(
      uploadId,
      path,
      current.revision || "absent",
      bytes,
    );
    await service.operation(uploadId, "activate", receipt);
    return {
      path,
      uploadId,
      rollback: async () => {
        await service.operation(uploadId, "rollback", receipt);
      },
      finalize: async () => {
        await service.operation(uploadId, "finalize", receipt);
      },
    };
  } catch (failure) {
    // Also resolve an activation whose reply was lost. A missing stage is safe.
    try {
      await service.operation(uploadId, "rollback", receipt);
    } catch (rollbackError) {
      if (!(
        rollbackError instanceof ArchiveServiceError &&
        rollbackError.status === 404
      ))
        throw new Error(
          `The record was not saved. Ask the administrator to check pending archive upload ${uploadId} before retrying. Existing files are retained for recovery.`,
        );
    }
    throw failure;
  } finally {
    // Temporary Storage cleanup must not hide a successful activation or lose
    // the transaction handle needed to restore/finalize its file.
    try {
      await staging.remove([stagedPath]);
    } catch {
      /* retry/retention cleanup is independent of the saved attachment */
    }
  }
}
