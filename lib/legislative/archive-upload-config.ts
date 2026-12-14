import { archiveBaseUrl, type ArchiveEnvironment } from "./archive-path";

export type ArchiveUploadEnvironment = ArchiveEnvironment & {
  [key: string]: string | undefined;
  ARCHIVE_UPLOAD_URL?: string;
  ARCHIVE_UPLOAD_TOKEN?: string;
};

export function archiveUploadConfig(environment: ArchiveUploadEnvironment) {
  if (!archiveBaseUrl(environment)) return undefined;
  const token = environment.ARCHIVE_UPLOAD_TOKEN;
  const source = environment.ARCHIVE_UPLOAD_URL?.trim();
  if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(token) || !source)
    return undefined;
  try {
    const url = new URL(source);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !["", "/"].includes(url.pathname) ||
      /[\s\\%]/.test(source)
    )
      return undefined;
    // Public readers must never point at the authenticated writer.
    if (url.origin === archiveBaseUrl(environment)!.origin) return undefined;
    return { origin: url.origin, token };
  } catch {
    return undefined;
  }
}
