import type { LegislativeDocument } from "@/types";

export function documentCoauthorNames(
  document: Pick<
    LegislativeDocument,
    "approvalMode" | "coAuthor" | "coAuthor2"
  >,
): string[] {
  if (document.approvalMode === "mass_motion") return [];
  return [
    ...new Set(
      [document.coAuthor, document.coAuthor2]
        .filter((name): name is string => Boolean(name?.trim()))
        .map((name) => name.trim()),
    ),
  ];
}

export function documentAuthorshipSummary(
  document: Pick<
    LegislativeDocument,
    "approvalMode" | "author" | "coAuthor" | "coAuthor2"
  >,
  separator = " | ",
): string {
  if (document.approvalMode === "mass_motion") return "Approval: Mass motion";
  const coauthors = documentCoauthorNames(document);
  const credit = coauthors.length
    ? `${separator}${coauthors.length > 1 ? "Co-authors" : "Co-author"}: ${coauthors.join("; ")}`
    : "";
  return `Author: ${document.author}${credit}`;
}
