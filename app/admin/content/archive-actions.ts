"use server";

import { officeContext, contentAllowed, allowed } from "@/lib/offices/server";
import {
  checkArchiveDateBinding,
  configuredArchiveService,
} from "@/lib/admin/archive-upload";
import {
  archiveCollectionForRecord,
  archiveRecordIdentity,
  expectedArchiveDocumentPath,
} from "@/lib/legislative/archive-path";
import { definitions } from "@/lib/content/schema";

/** Private existence check. No writer credential or arbitrary path reaches the browser. */
export async function inspectArchivePdf(form: FormData): Promise<{
  path?: string;
  exists?: boolean;
  revision?: string;
  error?: string;
}> {
  const context = await officeContext(true);
  try {
    if (
      [
        "collection",
        "original",
        "office_id",
        "year",
        "number",
        "updated_at",
        "date",
        "document_type",
      ].some((key) => form.getAll(key).length > 1)
    )
      throw new Error("Check one PDF destination at a time.");
    const collection = form.get("collection");
    if (
      collection !== "resolutions" &&
      collection !== "ordinances" &&
      collection !== "documents"
    )
      throw new Error(
        "Archive PDFs are available for resolutions, ordinances, Minutes and Agenda.",
      );
    if (form.get("content_scope") !== "legislative")
      throw new Error("Choose a Legislative record.");
    const original = String(form.get("original") || "");
    let documentType = form.get("document_type");
    if (original) {
      const { data, error } = await context.client
        .from(definitions[collection].table)
        .select("*")
        .eq("id", original)
        .maybeSingle();
      if (
        error ||
        !data ||
        data.deleted_at != null ||
        data.content_scope !== "legislative" ||
        data.published !== true ||
        !contentAllowed(context, collection, data, "write")
      )
        throw new Error(
          "This record is unavailable or you do not have editing access.",
        );
      if (String(data.updated_at) !== String(form.get("updated_at")))
        throw new Error(
          "This record changed. Reload it before checking the PDF.",
        );
      if (
        data.document_type &&
        documentType &&
        data.document_type !== documentType
      )
        throw new Error("An existing document type cannot be changed.");
      documentType = data.document_type || documentType;
    } else {
      const office = context.offices.find(
        (item) =>
          item.id === form.get("office_id") &&
          item.department === "legislative" &&
          item.active,
      );
      if (!office || !allowed(context, office.id, "write"))
        throw new Error(
          "You do not have editing access to this Legislative office.",
        );
    }
    const kind = archiveCollectionForRecord(collection, documentType);
    if (!kind)
      throw new Error(
        "Choose a resolution, ordinance, Minutes or Agenda record.",
      );
    const identity = archiveRecordIdentity(kind, {
      year: form.get("year"),
      number: form.get("number"),
      date: form.get("date"),
    });
    const path = expectedArchiveDocumentPath(
      kind,
      identity.year,
      identity.reference,
    );
    await checkArchiveDateBinding(context.client, kind, path, original);
    const state = await configuredArchiveService().inspect(path);
    return {
      path,
      exists: state.exists,
      ...(state.revision ? { revision: state.revision } : {}),
    };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unable to check the archive PDF.",
    };
  }
}
