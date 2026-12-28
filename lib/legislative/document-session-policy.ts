/** Session links are an explicit, optional document relationship for every date. */
export function isDocumentSessionOptional(
  collection: string,
  documentType?: unknown,
) {
  return (
    collection === "ordinances" ||
    collection === "resolutions" ||
    (collection === "documents" &&
      (documentType === "agenda" || documentType === "minutes"))
  );
}
