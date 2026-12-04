export type ArchiveDocumentCollection =
  "ordinances" | "resolutions" | "minutes" | "agenda";
export type ArchiveEnvironment = {
  VERCEL_ENV?: string;
  ARCHIVE_BASE_URL?: string;
};

const folders: Record<ArchiveDocumentCollection, string> = {
  ordinances: "Ordinance",
  resolutions: "Resolution",
  minutes: "Minutes",
  agenda: "Agenda",
};

/** Minutes and Agenda remain subtypes of the existing documents collection. */
export function archiveCollectionForRecord(
  collection: string,
  documentType?: unknown,
): ArchiveDocumentCollection | undefined {
  if (collection === "ordinances" || collection === "resolutions")
    return collection;
  if (
    collection === "documents" &&
    (documentType === "minutes" || documentType === "agenda")
  )
    return documentType;
  return undefined;
}

/** Use the record's existing fields; never ask staff to enter its year twice. */
export function archiveRecordIdentity(
  collection: ArchiveDocumentCollection,
  row: Record<string, unknown>,
): { year: number; reference: string } {
  if (collection === "ordinances" || collection === "resolutions")
    return { year: Number(row.year), reference: String(row.number || "") };
  const reference = String(row.date || "");
  return { year: Number(reference.slice(0, 4)), reference };
}

/** A full, real ISO date is needed for date-based filenames and publication. */
export function archiveDateYear(value: unknown): number | undefined {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)
  )
    return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    return undefined;
  return Number(value.slice(0, 4));
}

function containsControl(value: string) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function validFilename(value: string) {
  return (
    value.length <= 180 &&
    /^[A-Za-z0-9][A-Za-z0-9 _().-]*\.pdf$/i.test(value) &&
    !value.includes("..") &&
    !containsControl(value)
  );
}

/** Staff enter a basename; folder and year are always derived on the server. */
export function archiveDocumentPath(
  collection: ArchiveDocumentCollection,
  year: number,
  filename: string,
): string {
  if (!Object.hasOwn(folders, collection))
    throw new Error(
      "Choose a resolution, ordinance, minutes or agenda for the archive PDF.",
    );
  if (!Number.isInteger(year) || year < 1000 || year > 9999)
    throw new Error("Enter a valid four-digit archive year.");
  if (containsControl(filename))
    throw new Error("PDF filenames cannot contain control characters.");
  const name = filename.trim();
  if (!validFilename(name))
    throw new Error(
      "Enter only a PDF filename (up to 180 characters), using letters, numbers, spaces, dots, dashes, underscores or parentheses. Paths and URLs are not allowed.",
    );
  return `${folders[collection]}/${year}/${name}`;
}

/** Stored paths are canonical, unencoded relative paths, never filesystem URLs. */
export function parseArchivePath(value: unknown):
  | {
      collection: ArchiveDocumentCollection;
      year: number;
      filename: string;
      path: string;
    }
  | undefined {
  if (typeof value !== "string" || containsControl(value)) return undefined;
  const parts = value.split("/");
  if (parts.length !== 3 || !/^[1-9][0-9]{3}$/.test(parts[1])) return undefined;
  const collection =
    parts[0] === "Resolution"
      ? "resolutions"
      : parts[0] === "Ordinance"
        ? "ordinances"
        : parts[0] === "Minutes"
          ? "minutes"
          : parts[0] === "Agenda"
            ? "agenda"
            : undefined;
  if (!collection || !validFilename(parts[2])) return undefined;
  return {
    collection,
    year: Number(parts[1]),
    filename: parts[2],
    path: value,
  };
}

export function archiveFilename(value: unknown): string {
  return parseArchivePath(value)?.filename || "";
}

/** RN/ON use the official number; Minutes/Agenda use the existing ISO date. */
export function expectedArchiveDocumentPath(
  collection: ArchiveDocumentCollection,
  year: number,
  reference: string,
): string {
  if (collection === "minutes" || collection === "agenda") {
    if (archiveDateYear(reference) !== year)
      throw new Error("Enter a valid document date matching the archive year.");
    const [yyyy, mm, dd] = reference.split("-");
    const prefix = collection === "minutes" ? "MINUTE" : "AGENDA";
    return archiveDocumentPath(
      collection,
      year,
      `${prefix}${dd}${mm}${yyyy}.pdf`,
    );
  }
  if (collection !== "ordinances" && collection !== "resolutions")
    throw new Error("Choose a supported document type for the archive PDF.");
  // Preserve official leading zeros; remove only the matching terminal year.
  if (containsControl(reference))
    throw new Error("Check the document number before attaching a PDF.");
  let number = reference
    .trim()
    .replace(/^(?:Resolution|Ordinance)\s+(?:No\.?\s*)?/i, "");
  const suffix = number.match(/-([1-9][0-9]{3})$/);
  if (suffix) {
    if (Number(suffix[1]) !== year)
      throw new Error("The year in the document number must match Year.");
    number = number.slice(0, -suffix[0].length);
  }
  if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(number) || number.length > 80)
    throw new Error(
      "The PDF destination needs a document number using letters, digits and single dashes. Keep any official leading zeros.",
    );
  const prefix = collection === "resolutions" ? "RN" : "ON";
  return archiveDocumentPath(collection, year, `${prefix}${number}${year}.pdf`);
}

/** A shared origin enables the public archive in the configured deployment. */
export function archiveBaseUrl(
  environment: ArchiveEnvironment,
): URL | undefined {
  if (!["preview", "production"].includes(environment.VERCEL_ENV || ""))
    return undefined;
  const source = environment.ARCHIVE_BASE_URL?.trim();
  if (
    !source ||
    source.length > 2000 ||
    !/^https:\/\//i.test(source) ||
    /[\s\\%]/.test(source) ||
    containsControl(source)
  )
    return undefined;
  try {
    const url = new URL(source);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return undefined;
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return url;
  } catch {
    return undefined;
  }
}

export function archivePdfUrl(
  path: unknown,
  collection: ArchiveDocumentCollection,
  year: number,
  environment: ArchiveEnvironment,
): string | undefined {
  const parsed = parseArchivePath(path);
  const base = archiveBaseUrl(environment);
  if (
    !parsed ||
    !base ||
    parsed.collection !== collection ||
    parsed.year !== year
  )
    return undefined;
  return new URL(parsed.path.split("/").map(encodeURIComponent).join("/"), base)
    .href;
}
