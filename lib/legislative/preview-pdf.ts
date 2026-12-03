import type { Resolution } from "@/types";

type PreviewEnvironment = {
  VERCEL_ENV?: string;
  ARCHIVE_TEST_PDF_URL?: string;
};

/** Called only after the public repository has resolved a published record. */
export function resolutionPreviewPdfUrl(
  document: Pick<Resolution, "number" | "dateApproved" | "contentScope">,
  environment: PreviewEnvironment,
): string | undefined {
  if (
    environment.VERCEL_ENV !== "preview" ||
    document.contentScope !== "legislative" ||
    document.number.trim() !== "221-2026" ||
    document.dateApproved !== "2026-10-19"
  )
    return undefined;

  const source = environment.ARCHIVE_TEST_PDF_URL?.trim();
  if (
    !source ||
    source.length > 4000 ||
    !/^https:\/\//i.test(source) ||
    /[\s\\\u0000-\u001f\u007f]/.test(source)
  )
    return undefined;
  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}
