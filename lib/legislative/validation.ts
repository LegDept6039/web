import type { Collection } from "@/lib/content/schema";
import { publicationPosition } from "@/lib/admin/publication";
import { documentApprovalMode } from "./approval";
import {
  archiveCollectionForRecord,
  archiveDocumentPath,
  parseArchivePath,
} from "./archive-path";
import {
  COMMITTEE_DESCRIPTION_MAX_LENGTH,
  isDocumentCollection,
  isDocumentType,
} from "./config";
/** Only editable values are accepted. Existing legacy fields stay untouched on updates. */
export function parseLegislative(
  collection: Collection,
  form: FormData,
  existing: Record<string, unknown> | null,
) {
  const text = (key: string, required = true) => {
    const value = String(form.get(key) || "").trim();
    if (required && !value)
      throw new Error(`${key.replaceAll("_", " ")} is required.`);
    if (value.length > 30000) throw new Error("Content is too long.");
    return value;
  };
  const date = (key: string) => {
    const value = text(key);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw new Error("Enter a valid date.");
    return value;
  };
  if (
    form.getAll("author_id").length > 1 ||
    form.getAll("co_author_id").length > 1 ||
    form.getAll("co_author_2_id").length > 1
  )
    throw new Error(
      "Choose exactly one author and up to two different co-authors.",
    );
  if (form.getAll("approval_mode").length > 1)
    throw new Error("Choose one approval method.");
  if (form.getAll("session_id").length > 1)
    throw new Error("Choose one session or leave the document unlinked.");
  if (form.getAll("archive_filename").length > 1)
    throw new Error("Enter one archive PDF filename.");
  const row: Record<string, unknown> = {
    id: existing?.id || crypto.randomUUID(),
  };
  if (isDocumentCollection(collection)) {
    if (existing && existing.published !== true)
      throw new Error(
        "This document is unpublished. It is preserved outside the published-document workspace.",
      );
    row.published = true;
    row.sort_order = existing?.sort_order || 1;
  } else if (collection === "sessions" || collection === "committees") {
    // Publication is server-owned; a missing or forged draft flag has no effect.
    row.published = true;
    row.sort_order = existing?.sort_order || 1;
  } else {
    row.published = form.get("published") === "on";
    row.sort_order = publicationPosition(form);
  }
  if (!existing) row.is_sample = false;
  if (collection === "sessions") {
    Object.assign(row, {
      name: text("name"),
      number: text("number"),
      date: date("date"),
      type: text("type"),
    });
    if (
      !["Regular session", "Special session"].includes(String(row.type)) &&
      row.type !== existing?.type
    )
      throw new Error("Choose Regular or Special.");
    if (!existing)
      Object.assign(row, {
        description: "",
        agenda: [],
        image: "/images/department-placeholder.svg",
      });
  } else if (collection === "committees") {
    row.name = existing?.name || ""; // New names are resolved from the catalog on the server.
    row.master_id = existing?.master_id || text("master_id");
    if (form.has("responsibility") || !existing) {
      const description = text("responsibility", false);
      if (description.length > COMMITTEE_DESCRIPTION_MAX_LENGTH)
        throw new Error(
          `Committee description must be ${COMMITTEE_DESCRIPTION_MAX_LENGTH} characters or fewer.`,
        );
      row.responsibility = description;
    }
    for (const key of [
      "chair_id",
      "vice_chair_id",
      "member_1_id",
      "member_2_id",
      "member_3_id",
      "member_4_id",
    ])
      row[key] = text(key, false) || null;
    const members = [
      "chair_id",
      "vice_chair_id",
      "member_1_id",
      "member_2_id",
      "member_3_id",
      "member_4_id",
    ]
      .map((k) => row[k])
      .filter(Boolean);
    if (new Set(members).size !== members.length)
      throw new Error(
        "Choose a different official for each committee position.",
      );
    if (!existing) row.chair = "";
  } else {
    row.title = text("title");
    if (collection === "ordinances" || collection === "resolutions") {
      const approvalMode = documentApprovalMode(
        form.has("approval_mode")
          ? text("approval_mode", false)
          : existing?.approval_mode,
      );
      const authorId = text("author_id", false) || null;
      const coAuthorId = text("co_author_id", false) || null;
      // Older clients omit the new slot. Keep its saved value on authored
      // edits; an explicitly blank slot removes it. Mass motion clears it.
      const coAuthor2Id = form.has("co_author_2_id")
        ? text("co_author_2_id", false) || null
        : approvalMode === "authored" &&
            typeof existing?.co_author_2_id === "string"
          ? existing.co_author_2_id
          : null;
      if (
        approvalMode === "mass_motion" &&
        (authorId || coAuthorId || coAuthor2Id)
      )
        throw new Error(
          "Mass motion cannot have an individual author or co-author.",
        );
      if (approvalMode === "authored" && !authorId)
        throw new Error("Choose an author or select Mass motion.");
      Object.assign(row, {
        number: text("number"),
        date_approved: date("date_approved"),
        year: Number(text("year")),
        approval_mode: approvalMode,
        author_id: authorId,
        co_author_id: coAuthorId,
        co_author_2_id: coAuthor2Id,
        committee_id: text("committee_id"),
        session_id: form.has("session_id")
          ? text("session_id", false) || null
          : existing?.session_id || null,
        summary: text("summary"),
      });
      if (
        !Number.isInteger(row.year) ||
        row.year !== Number(String(row.date_approved).slice(0, 4))
      )
        throw new Error("Year must match the document date.");
      if (coAuthor2Id && !coAuthorId)
        throw new Error(
          "Choose the first co-author before a second co-author.",
        );
      const people = [authorId, coAuthorId, coAuthor2Id].filter(Boolean);
      if (new Set(people).size !== people.length)
        throw new Error("Author and co-authors must be different officials.");
      if (form.has("archive_operation")) {
        // The Save action resolves new destinations after staff/RLS checks.
        // A keep operation never silently renames an existing attachment.
        row.archive_path = existing?.archive_path || null;
        const saved = parseArchivePath(row.archive_path);
        if (
          saved &&
          saved.year !== row.year &&
          form.get("archive_operation") === "keep"
        )
          throw new Error(
            "Select or link the PDF for the corrected year before saving.",
          );
      } else if (form.has("archive_filename")) {
        const filename = String(form.get("archive_filename") || "");
        row.archive_path = filename
          ? archiveDocumentPath(collection, Number(row.year), filename)
          : null;
      } else if (existing?.archive_path) {
        const archive = parseArchivePath(existing.archive_path);
        if (!archive || archive.collection !== collection)
          throw new Error(
            "Review the saved archive PDF filename before saving.",
          );
        // Older clients omit this field. Preserve the filename while keeping
        // its folder aligned with any corrected document year.
        row.archive_path = archiveDocumentPath(
          collection,
          Number(row.year),
          archive.filename,
        );
      }
      if (approvalMode === "mass_motion")
        Object.assign(row, { author: "", co_author: null });
      if (!existing)
        Object.assign(row, {
          author: "",
          co_author: null,
          status: "Approved",
          pdf_url: null,
        });
    } else {
      const type = text("document_type");
      if (!isDocumentType(type) || ["ordinance", "resolution"].includes(type))
        throw new Error("Choose a valid document type.");
      if (existing?.document_type && existing.document_type !== type)
        throw new Error("An existing document type cannot be changed.");
      Object.assign(row, {
        document_type: type,
        date: date("date"),
        description: text("description"),
        session_id:
          type === "executive-order"
            ? null
            : form.has("session_id")
              ? text("session_id", false) || null
              : existing?.session_id || null,
      });
      const archiveKind = archiveCollectionForRecord(collection, type);
      if (
        archiveKind &&
        (form.has("archive_operation") || existing?.archive_path)
      ) {
        row.archive_path = existing?.archive_path || null;
        if (
          row.archive_path &&
          String(form.get("archive_operation") || "keep") === "keep"
        ) {
          const saved = parseArchivePath(row.archive_path);
          if (
            !saved ||
            saved.collection !== archiveKind ||
            saved.year !== Number(String(row.date).slice(0, 4))
          )
            throw new Error(
              "Review the saved archive PDF filename before saving.",
            );
          if (row.date !== existing?.date)
            throw new Error(
              "Select or link the PDF for the corrected date before saving.",
            );
        }
      }
      if (!existing) Object.assign(row, { category_id: null, file_url: "" });
    }
  }
  return row;
}
