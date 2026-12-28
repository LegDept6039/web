"use client";
import { LegislativeFields } from "@/components/admin/LegislativeFields";
import { DateInput } from "@/components/admin/DateInput";
import {
  PdfAttachment,
  type ArchiveAttachmentReadiness,
} from "@/components/admin/PdfAttachment";
import { PDF_LIMIT } from "@/lib/admin/document-pdf-validation";
import {
  emptyOptions,
  usesLegislativeFields,
  isDocumentCollection,
  type LegislativeOptions,
} from "@/lib/legislative/config";
import { DepartmentEditorFields } from "@/components/admin/DepartmentEditorFields";
import { DepartmentContactFields } from "@/components/admin/DepartmentContactFields";
import { DepartmentServiceFields } from "@/components/admin/DepartmentServiceFields";
import { GalleryImageFields } from "@/components/admin/GalleryImageFields";
import { ServiceFormAttachment } from "@/components/admin/ServiceFormAttachment";
import { stageServiceFormUpload } from "@/lib/admin/service-form-upload";
import { serviceEditorBody } from "@/lib/content/service";
import { OfficialEditorFields } from "@/components/admin/OfficialEditorFields";
import dynamic from "next/dynamic";
import { PublicationFields } from "@/components/admin/PublicationFields";
import {
  legacyDocument,
  richTextPlain,
  validateRichText,
  type RichNode,
} from "@/lib/content/rich-text";
import Image from "next/image";
import { useActionState, useState, useEffect, useRef } from "react";
import type { Office } from "@/lib/offices/permissions";
import { isBarangayAffairsOffice } from "@/lib/barangays/permissions";
import type { BarangayNewsOption } from "@/lib/barangays/news";
import { definitions, type Collection } from "@/lib/content/schema";
import { label } from "@/lib/admin/content";
import { saveContent, deleteContent } from "./actions";
import { inspectArchivePdf } from "./archive-actions";
import {
  archiveCollectionForRecord,
  expectedArchiveDocumentPath,
} from "@/lib/legislative/archive-path";
import {
  documentNumberForEditor,
  documentNumberForSave,
} from "@/lib/legislative/document-number";
const RichTextEditor = dynamic(
  () => import("@/components/admin/RichTextEditor"),
  { ssr: false },
);
export function ContentForm({
  collection,
  row = {},
  offices,
  canWrite = true,
  canDelete = false,
  superadmin = false,
  scope = "executive",
  legislativeOptions = emptyOptions,
  barangayOptions = [],
  archiveUploadsEnabled = false,
}: {
  legislativeOptions?: LegislativeOptions;
  barangayOptions?: BarangayNewsOption[];
  collection: Collection;
  row?: Record<string, unknown>;
  offices: Office[];
  canWrite?: boolean;
  canDelete?: boolean;
  superadmin?: boolean;
  scope?: "legislative" | "executive";
  archiveUploadsEnabled?: boolean;
}) {
  // React resets native file inputs after an action, including validation errors.
  // Keep the selected bytes with the preview so a retry cannot silently omit them.
  const [selectedOffice, setSelectedOffice] = useState(
    String(
      row.office_id ||
        (scope === "legislative"
          ? offices.find((o) => o.department === "legislative")?.id
          : offices.length === 1
            ? offices[0].id
            : "") ||
        "",
    ),
  );
  const [initialRich] = useState<RichNode>(
    () =>
      (row.rich_body as RichNode) ||
      legacyDocument(
        collection === "news"
          ? Array.isArray(row.content)
            ? row.content
            : []
          : collection === "services"
            ? serviceEditorBody(row).split(/\r?\n/)
            : String(row.description || ""),
      ),
  );
  const rich = useRef(initialRich);
  const selectedFiles = useRef<Record<string, File>>({});
  const [documentNumber, setDocumentNumber] = useState(
    collection === "resolutions" || collection === "ordinances"
      ? documentNumberForEditor(row.number, row.year)
      : String(row.number || ""),
  );
  const [documentYear, setDocumentYear] = useState(String(row.year || ""));
  const [documentDate, setDocumentDate] = useState(String(row.date || ""));
  const [archiveDocumentType, setArchiveDocumentType] = useState(
    String(row.document_type || ""),
  );
  const archiveCollection =
    archiveUploadsEnabled && scope === "legislative"
      ? archiveCollectionForRecord(collection, archiveDocumentType)
      : undefined;
  let archiveDestination = "";
  if (archiveCollection) {
    try {
      archiveDestination = expectedArchiveDocumentPath(
        archiveCollection,
        Number(
          collection === "documents" ? documentDate.slice(0, 4) : documentYear,
        ),
        collection === "documents" ? documentDate : documentNumber,
      );
    } catch {
      // The attachment controls explain invalid identity fields beside the picker.
    }
  }
  const [archiveReadiness, setArchiveReadiness] =
    useState<ArchiveAttachmentReadiness>();
  const [archiveCheckVersion, setArchiveCheckVersion] = useState(0);
  const archiveReady =
    !archiveCollection ||
    (archiveReadiness?.destination === archiveDestination &&
      archiveReadiness.ready);
  const [archiveSubmitError, setArchiveSubmitError] = useState("");
  const galleryFiles = useRef<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState("");
  const [error, action, pending] = useActionState(
    async (state: string, form: FormData) => {
      if (archiveCollection && form.get("archive_check_status") !== "ready")
        return (
          archiveReadiness?.message ||
          "Wait for the archive PDF check before saving."
        );
      if (collection === "resolutions" || collection === "ordinances")
        form.set(
          "number",
          documentNumberForSave(form.get("number"), form.get("year"), row),
        );
      if (["news", "programs", "services"].includes(collection)) {
        try {
          const doc = validateRichText(rich.current, true);
          form.set("rich_body", JSON.stringify(doc));
          if (collection === "news") form.set("content", richTextPlain(doc));
          if (collection === "services") form.set("body", richTextPlain(doc));
        } catch (error) {
          return error instanceof Error ? error.message : "Invalid content.";
        }
      }
      for (const [name, file] of Object.entries(selectedFiles.current))
        form.set(name, file);
      if (collection === "services") {
        try {
          await stageServiceFormUpload(
            form,
            String(form.get("office_id") || selectedOffice),
            setUploadStatus,
          );
        } catch (error) {
          setUploadStatus("");
          return error instanceof Error ? error.message : "Form upload failed.";
        }
      }
      const pdf = form.get("document_pdf");
      form.delete("document_pdf");
      if (
        scope === "legislative" &&
        isDocumentCollection(collection) &&
        pdf instanceof File &&
        pdf.size
      ) {
        try {
          if (pdf.size > PDF_LIMIT || pdf.type !== "application/pdf")
            return "Choose a PDF up to 10 MB.";
          setUploadStatus("Uploading PDF...");
          const response = await fetch("/admin/document-upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collection,
              officeId: offices.find((o) => o.department === "legislative")?.id,
              original: form.get("original"),
              type: pdf.type,
              size: pdf.size,
            }),
          });
          const upload = await response.json();
          if (!response.ok)
            throw new Error(upload.error || "Unable to prepare PDF upload.");
          const result = await fetch(upload.signedUrl, {
            method: "PUT",
            headers: { "Content-Type": "application/pdf" },
            body: pdf,
          });
          if (!result.ok) throw new Error("PDF upload failed. Please retry.");
          form.set("document_upload_path", upload.path);
          setUploadStatus("Checking PDF and saving document...");
        } catch (error) {
          setUploadStatus("");
          return error instanceof Error ? error.message : "PDF upload failed.";
        }
      }
      const file = form.get("news_image");
      form.delete("news_image"); // Image bytes go directly to Storage, never through a Server Action.
      form.delete("gallery_images_files");
      if (
        (collection === "news" || collection === "programs") &&
        file instanceof File &&
        file.size
      ) {
        try {
          if (
            file.size > 10 * 1024 * 1024 ||
            !["image/jpeg", "image/png"].includes(file.type)
          )
            return "Choose a JPG or PNG image up to 10 MB.";
          setUploadStatus("Uploading image...");
          const officeId =
            scope === "legislative"
              ? offices.find((o) => o.department === "legislative")?.id
              : form.get("office_id");
          const response = await fetch("/admin/news-upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collection,
              officeId,
              original: form.get("original"),
              type: file.type,
              size: file.size,
            }),
          });
          const upload = await response.json();
          if (!response.ok)
            throw new Error(upload.error || "Unable to prepare image upload.");
          const result = await fetch(upload.signedUrl, {
            method: "PUT",
            headers: { "Content-Type": file.type },
            body: file,
          });
          if (!result.ok) throw new Error("Image upload failed. Please retry.");
          form.set("news_upload_path", upload.path);
          setUploadStatus("Validating image and saving record...");
        } catch (error) {
          setUploadStatus("");
          return error instanceof Error ? error.message : "Upload failed.";
        }
      }
      if (collection === "news" || collection === "programs") {
        const paths: string[] = [];
        try {
          for (const [index, image] of galleryFiles.current.entries()) {
            setUploadStatus(
              `Uploading gallery photo ${index + 1} of ${galleryFiles.current.length}...`,
            );
            const response = await fetch("/admin/news-upload", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                collection,
                officeId: selectedOffice,
                original: form.get("original"),
                type: image.type,
                size: image.size,
              }),
            });
            const upload = await response.json();
            if (!response.ok)
              throw new Error(
                upload.error || "Unable to prepare photo upload.",
              );
            const result = await fetch(upload.signedUrl, {
              method: "PUT",
              headers: { "Content-Type": image.type },
              body: image,
            });
            if (!result.ok)
              throw new Error("Gallery photo upload failed. Please retry.");
            paths.push(upload.path);
          }
          form.set("gallery_upload_paths", JSON.stringify(paths));
          setUploadStatus("Checking photos and saving record...");
        } catch (error) {
          setUploadStatus("");
          return error instanceof Error
            ? error.message
            : "Gallery upload failed.";
        }
      }
      const result = await saveContent(state, form);
      setUploadStatus("");
      if (result && archiveCollection) {
        setArchiveReadiness(undefined);
        setArchiveCheckVersion((version) => version + 1);
      }
      return result;
    },
    "",
  );
  const [deleteError, remove, deleting] = useActionState(deleteContent, "");
  const [preview, setPreview] = useState<string>();
  const [photoError, setPhotoError] = useState("");
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const legislative =
    scope === "legislative" && usesLegislativeFields(collection);
  const legislativeOfficial =
    scope === "legislative" && collection === "officials";
  const definition = definitions[collection];
  const barangayNews =
    collection === "news" &&
    isBarangayAffairsOffice(
      offices.find((office) => office.id === selectedOffice),
    );
  const photoColumn = "photo_url";
  const original = String(row[definition.key] || "");
  const hidden = (
    <>
      <input type="hidden" name="content_scope" value={scope} />
      <input type="hidden" name="collection" value={collection} />
      <input type="hidden" name="original" value={original} />
      <input
        type="hidden"
        name="updated_at"
        value={String(row.updated_at || "")}
      />
    </>
  );
  return (
    <>
      <form
        className={`staff-form staff-card${collection === "departments" ? " department-edit-form" : legislativeOfficial ? " profile-edit-form" : ""}`}
        action={action}
        onSubmit={(event) => {
          if (!archiveCollection) return;
          const status = event.currentTarget.elements.namedItem(
            "archive_check_status",
          );
          if (
            !archiveReady ||
            !(status instanceof HTMLInputElement) ||
            status.value !== "ready"
          ) {
            event.preventDefault();
            setArchiveSubmitError(
              archiveReadiness?.message ||
                "Wait for the archive PDF check before saving.",
            );
          }
        }}
        onReset={
          ["contacts", "services"].includes(collection) ||
          (scope === "legislative" && isDocumentCollection(collection))
            ? (event) => event.preventDefault()
            : undefined
        }
        onChange={(event) => {
          const input = event.target;
          if (input instanceof HTMLSelectElement && input.name === "office_id")
            setSelectedOffice(input.value);
          if (input instanceof HTMLInputElement && input.name === "number")
            setDocumentNumber(input.value);
          if (input instanceof HTMLInputElement && input.name === "year")
            setDocumentYear(input.value);
          if (input instanceof HTMLInputElement && input.name === "date")
            setDocumentDate(input.value);
          if (
            input instanceof HTMLSelectElement &&
            input.name === "document_type"
          )
            setArchiveDocumentType(input.value);
          if (input instanceof HTMLInputElement && input.type === "file") {
            const file = input.files?.[0];
            if (file) selectedFiles.current[input.name] = file;
            else delete selectedFiles.current[input.name];
          }
        }}
      >
        {hidden}
        <fieldset disabled={!canWrite || pending}>
          <legend>
            {canWrite
              ? collection === "departments"
                ? "Department page and head"
                : legislativeOfficial
                  ? "Official profile"
                  : "Record details"
              : "View only"}
          </legend>
          {scope === "executive" &&
          ((collection === "departments" && original) ||
            (!superadmin && (original || offices.length === 1))) ? (
            <p>
              Owning office:{" "}
              {
                offices.find((o) => o.id === (row.office_id || offices[0]?.id))
                  ?.name
              }
              <input
                type="hidden"
                name="office_id"
                value={String(row.office_id || offices[0]?.id || "")}
              />
            </p>
          ) : (
            scope === "executive" && (
              <label>
                Owning office
                <select
                  name="office_id"
                  defaultValue={String(row.office_id || "")}
                  required={
                    [
                      "news",
                      "programs",
                      "departments",
                      "contacts",
                      "services",
                    ].includes(collection) || !superadmin
                  }
                  disabled={Boolean(original) && !superadmin}
                >
                  <option value="">Unassigned (Super Admin only)</option>
                  {offices
                    .filter(
                      (office) =>
                        collection === "news" ||
                        !isBarangayAffairsOffice(office),
                    )
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.active ? "" : " (inactive)"}
                      </option>
                    ))}
                </select>
              </label>
            )
          )}
          {collection === "news" && (
            <p className="staff-note">
              {barangayNews
                ? "Choose the barangay this news article is about."
                : "News is categorized automatically by its owning office."}
            </p>
          )}
          {barangayNews && (
            <label>
              Barangay
              <select
                name="barangay_id"
                defaultValue={String(row.barangay_id || "")}
                required
              >
                <option value="">Choose a barangay...</option>
                {barangayOptions.map((barangay) => (
                  <option key={barangay.id} value={barangay.id}>
                    {barangay.name}
                    {barangay.published ? "" : " (unpublished)"}
                  </option>
                ))}
              </select>
              {!barangayOptions.length && (
                <span className="staff-note">
                  Add a barangay profile before creating news.
                </span>
              )}
            </label>
          )}
          {legislativeOfficial && (
            <OfficialEditorFields
              row={row}
              editable={canWrite}
              options={legislativeOptions}
            />
          )}
          {collection === "officials" && !legislativeOfficial && (
            <>
              {original && <p className="staff-note">Record ID: {original}</p>}
              <label>
                Profile picture (JPEG, PNG, WebP; up to 10 MB)
                <input
                  name="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    setPhotoError("");
                    if (
                      file &&
                      (file.size > 10 * 1024 * 1024 ||
                        !["image/jpeg", "image/png", "image/webp"].includes(
                          file.type,
                        ))
                    ) {
                      event.target.value = "";
                      setPreview(undefined);
                      setPhotoError(
                        "Choose a JPEG, PNG, or WebP image up to 10 MB.",
                      );
                      return;
                    }
                    setPreview(file ? URL.createObjectURL(file) : undefined);
                  }}
                />
              </label>
              {preview || row[photoColumn] ? (
                <div className="official-upload-preview">
                  <Image
                    unoptimized
                    width={180}
                    height={180}
                    key={preview || String(row[photoColumn])}
                    src={preview || String(row[photoColumn])}
                    alt="Profile photo preview"
                    onError={(e) => {
                      e.currentTarget.hidden = true;
                      setPhotoError(
                        "Preview unavailable. You can select a replacement image.",
                      );
                    }}
                  />
                </div>
              ) : (
                <p className="staff-note">
                  No photo selected. A profile silhouette will be shown.
                </p>
              )}
              {photoError && <p role="alert">{photoError}</p>}
              {Boolean(row[photoColumn]) && (
                <label>
                  <input name="remove_photo" type="checkbox" />
                  Remove current photo (a selected replacement takes priority)
                </label>
              )}
            </>
          )}
          {collection === "departments" && (
            <DepartmentEditorFields row={row} editable={canWrite} />
          )}
          {(collection === "news" || collection === "programs") && (
            <>
              <label>
                Featured image (JPG, JPEG, PNG; up to 10 MB)
                <input
                  name="news_image"
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    setPhotoError("");
                    if (
                      file &&
                      (file.size > 10 * 1024 * 1024 ||
                        !["image/jpeg", "image/png"].includes(file.type))
                    ) {
                      event.target.value = "";
                      setPreview(undefined);
                      setPhotoError("Choose a JPG or PNG image up to 10 MB.");
                      return;
                    }
                    setPreview(file ? URL.createObjectURL(file) : undefined);
                  }}
                />
              </label>
              {Boolean(preview || row.image) && (
                <Image
                  unoptimized
                  width={300}
                  height={200}
                  src={preview || String(row.image)}
                  alt={
                    collection === "news"
                      ? "News image preview"
                      : "Program image preview"
                  }
                />
              )}
              {photoError && <p role="alert">{photoError}</p>}
              <GalleryImageFields
                images={
                  Array.isArray(row.gallery_images)
                    ? (row.gallery_images as string[])
                    : []
                }
                onFilesChange={(files) => {
                  galleryFiles.current = files;
                }}
              />
            </>
          )}
          {legislative && isDocumentCollection(collection) && (
            <p className="staff-note">
              Valid documents are published when saved.
            </p>
          )}
          {collection === "sessions" && (
            <p className="staff-note">Sessions are published when saved.</p>
          )}
          {collection === "committees" && (
            <p className="staff-note">
              Committees are always published. Assign officials for this term
              below; unfilled positions remain unassigned.
            </p>
          )}
          {legislative && (
            <LegislativeFields
              onDateChange={setDocumentDate}
              collection={collection}
              row={row}
              options={legislativeOptions}
              archiveUploadsEnabled={Boolean(archiveCollection)}
            />
          )}
          {legislative && isDocumentCollection(collection) && (
            <PdfAttachment
              url={String(
                row[collection === "documents" ? "file_url" : "pdf_url"] || "",
              )}
              onFileChange={(file) => {
                setArchiveReadiness(undefined);
                if (file) selectedFiles.current.document_pdf = file;
                else delete selectedFiles.current.document_pdf;
              }}
              onReadinessChange={(readiness) => {
                setArchiveReadiness(readiness);
                setArchiveSubmitError("");
              }}
              archive={
                archiveCollection
                  ? {
                      collection: archiveCollection,
                      reference:
                        collection === "documents"
                          ? documentDate
                          : documentNumber,
                      year:
                        collection === "documents"
                          ? documentDate.slice(0, 4)
                          : documentYear,
                      currentPath: String(row.archive_path || ""),
                      enabled: canWrite,
                      choiceIdentity: `${original}:${selectedOffice}:${String(row.updated_at || "")}`,
                      identity: `${original}:${selectedOffice}:${String(row.updated_at || "")}:${archiveCheckVersion}`,
                      inspect: async () => {
                        const form = new FormData();
                        form.set("collection", collection);
                        form.set("content_scope", "legislative");
                        form.set("original", original);
                        form.set("updated_at", String(row.updated_at || ""));
                        form.set("office_id", selectedOffice);
                        form.set("number", documentNumber);
                        form.set("year", documentYear);
                        form.set("date", documentDate);
                        form.set("document_type", archiveDocumentType);
                        return inspectArchivePdf(form);
                      },
                    }
                  : undefined
              }
            />
          )}
          {collection === "contacts" && <DepartmentContactFields row={row} />}
          {collection === "services" && (
            <DepartmentServiceFields row={row}>
              <RichTextEditor
                label="Body"
                initial={initialRich}
                legacy={[]}
                disabled={!canWrite || pending}
                onChange={(doc) => {
                  rich.current = doc;
                }}
              />
              <ServiceFormAttachment
                id={original}
                name={String(row.form_name || "")}
                hasAttachment={Boolean(row.form_path)}
              />
            </DepartmentServiceFields>
          )}
          {Object.entries(definition.fields).map(([name, field]) => {
            if (name === "galleryImages") return null;
            if (collection === "services") return null;
            if (
              collection === "contacts" &&
              ["type", "value", "label"].includes(name)
            )
              return null;
            if (
              [
                "reportFrequency",
                "reportYear",
                "annualPdfPath",
                "q1PdfPath",
                "q2PdfPath",
                "q3PdfPath",
                "q4PdfPath",
              ].includes(name)
            )
              return null;
            if (name === "termId") return null;
            if (legislative) return null;
            if (legislativeOfficial) return null;
            if (scope === "legislative" && name === "isSample") return null;
            if (collection === "departments") return null;
            if (
              [
                "officeId",
                "barangayId",
                "contentScope",
                "headPhoto",
                "imageUrl",
                "attachmentPath",
              ].includes(name)
            )
              return null;
            if (
              ["contacts", "news", "programs"].includes(collection) &&
              name === "id"
            )
              return original ? (
                <input key={name} type="hidden" name="id" value={original} />
              ) : null;
            if (
              (collection === "news" && ["image", "category"].includes(name)) ||
              (collection === "programs" && name === "image")
            )
              return null;
            if (collection === "news" && name === "content")
              return (
                <div key={name}>
                  <p className="required-field-title">
                    Content <span aria-hidden="true">*</span>
                  </p>
                  <RichTextEditor
                    initial={initialRich}
                    legacy={[]}
                    disabled={!canWrite || pending}
                    onChange={(doc) => {
                      rich.current = doc;
                    }}
                  />
                </div>
              );
            if (
              collection === "officials" &&
              ([
                "id",
                "photoUrl",
                "legislativeRole",
                "branch",
                "serviceYears",
              ].includes(name) ||
                (scope === "legislative" && name === "role"))
            )
              return null;
            const value = row[field.column];
            const required =
              !field.optional || (collection === "programs" && name === "slug");
            const props = {
              name: field.column,
              required,
              defaultValue: value == null ? "" : String(value),
            };
            return (
              <label key={name}>
                {label(name)}
                {!required ? " (optional)" : ""}
                {field.kind === "boolean" ? (
                  <input
                    type="checkbox"
                    name={field.column}
                    defaultChecked={value === true}
                  />
                ) : field.values ? (
                  <select {...props}>
                    <option value="">Select...</option>
                    {field.values.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ) : field.kind === "date" ? (
                  <DateInput {...props} aria-label={label(name)} />
                ) : field.kind === "list" ? (
                  <>
                    <textarea
                      {...props}
                      defaultValue={
                        Array.isArray(value) ? value.join("\n") : ""
                      }
                    />
                    <span className="staff-note">
                      One item or paragraph per line.
                    </span>
                  </>
                ) : [
                    "body",
                    "headDescription",
                    "description",
                    "summary",
                    "excerpt",
                    "responsibility",
                  ].includes(name) ? (
                  <textarea {...props} />
                ) : (
                  <input
                    {...props}
                    readOnly={Boolean(
                      original && field.column === definition.key,
                    )}
                    type={field.kind === "integer" ? "number" : "text"}
                  />
                )}
              </label>
            );
          })}
          {collection === "programs" && (
            <div>
              <p className="required-field-title">
                Body <span aria-hidden="true">*</span>
              </p>
              <RichTextEditor
                label="Body"
                initial={initialRich}
                legacy={[]}
                disabled={!canWrite || pending}
                onChange={(doc) => {
                  rich.current = doc;
                }}
              />
            </div>
          )}
          {collection !== "departments" &&
            collection !== "sessions" &&
            collection !== "committees" &&
            !(legislative && isDocumentCollection(collection)) && (
              <PublicationFields
                collection={collection}
                office={selectedOffice}
                branch={scope}
                original={String(row.id || "")}
                published={row.published === true}
                position={Number(row.sort_order || 0)}
              />
            )}
        </fieldset>
        {error && (
          <p role="alert" className="staff-error">
            {error}
          </p>
        )}
        {uploadStatus && <p role="status">{uploadStatus}</p>}
        {archiveSubmitError && <p role="alert">{archiveSubmitError}</p>}
        {canWrite && (
          <button
            className="button button-blue"
            disabled={pending || !archiveReady}
          >
            {pending ? "Saving..." : "Save record"}
          </button>
        )}
      </form>
      {original && canDelete && (
        <details className="staff-card">
          <summary>Delete this record</summary>
          <form action={remove} className="staff-form">
            {hidden}
            <label>
              <input type="checkbox" name="confirm" required />
              Permanently delete this record
            </label>
            {deleteError && <p role="alert">{deleteError}</p>}
            <button className="button" disabled={deleting}>
              {deleting ? "Deleting..." : "Delete record"}
            </button>
          </form>
        </details>
      )}
    </>
  );
}
