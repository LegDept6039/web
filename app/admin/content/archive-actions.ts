"use server";

import { officeContext, contentAllowed, allowed } from "@/lib/offices/server";
import { configuredArchiveService } from "@/lib/admin/archive-upload";
import { expectedArchiveDocumentPath } from "@/lib/legislative/archive-path";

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
      ].some((key) => form.getAll(key).length > 1)
    )
      throw new Error("Check one PDF destination at a time.");
    const collection = form.get("collection");
    if (collection !== "resolutions" && collection !== "ordinances")
      throw new Error(
        "Archive PDFs are available for resolutions and ordinances.",
      );
    if (form.get("content_scope") !== "legislative")
      throw new Error("Choose a Legislative record.");
    const original = String(form.get("original") || "");
    if (original) {
      const { data, error } = await context.client
        .from(collection)
        .select("*")
        .eq("id", original)
        .maybeSingle();
      if (
        error ||
        !data ||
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
    const path = expectedArchiveDocumentPath(
      collection,
      Number(form.get("year")),
      String(form.get("number") || ""),
    );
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
