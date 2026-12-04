import { parseArchivePath } from "./archive-path";

export type ArchiveUploadConfig = { origin: string; token: string };
export type ArchiveFileState = {
  path: string;
  exists: boolean;
  revision: string | null;
};
export type ArchiveReceipt = {
  uploadId: string;
  path: string;
  revision: string;
  state?: string;
};

export class ArchiveServiceError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

/** Credentials stay in the server caller; requests cannot follow redirects. */
export function archiveService(
  config: ArchiveUploadConfig,
  fetcher: typeof fetch = fetch,
) {
  async function request(endpoint: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await fetcher(`${config.origin}${endpoint}`, {
        ...init,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
        headers: { ...init.headers, Authorization: `Bearer ${config.token}` },
      });
    } catch {
      throw new ArchiveServiceError(
        "The archive upload service could not be reached. Your previous attachment has been kept.",
      );
    }
    if (!response.ok) {
      const messages: Record<number, string> = {
        401: "The archive upload service credentials need checking by the administrator.",
        403: "The archive upload service denied this operation.",
        404: "The expected PDF or archive upload could not be found.",
        409: "The archive PDF already exists or changed. Check it again and explicitly confirm replacement before saving.",
        413: "Choose a PDF up to 10 MB.",
        422: "The archive service rejected the PDF. Export a readable PDF and try again.",
      };
      throw new ArchiveServiceError(
        messages[response.status] ||
          "The archive could not save this PDF. Your previous attachment has been kept.",
        response.status,
      );
    }
    try {
      const result: unknown = await response.json();
      if (!result || typeof result !== "object" || Array.isArray(result))
        throw new Error();
      return result as Record<string, unknown>;
    } catch {
      throw new ArchiveServiceError(
        "The archive service returned an invalid response. Your previous attachment has been kept.",
      );
    }
  }
  return {
    async inspect(path: string): Promise<ArchiveFileState> {
      const result = await request(
        `/v1/files?${new URLSearchParams({ path })}`,
      );
      if (
        result.path !== path ||
        typeof result.exists !== "boolean" ||
        (result.exists
          ? !/^[a-f0-9]{64}$/.test(String(result.revision))
          : result.revision !== null)
      )
        throw new ArchiveServiceError(
          "The archive returned an invalid file check.",
        );
      return result as ArchiveFileState;
    },
    async stage(
      uploadId: string,
      path: string,
      expected: string,
      bytes: Uint8Array,
    ): Promise<ArchiveReceipt> {
      const result = await request(
        `/v1/uploads/${uploadId}?${new URLSearchParams({ path, expected })}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: new Uint8Array(bytes),
        },
      );
      if (
        result.uploadId !== uploadId ||
        result.path !== path ||
        !/^[a-f0-9]{64}$/.test(String(result.revision))
      )
        throw new ArchiveServiceError(
          "The archive returned an invalid upload receipt.",
        );
      return result as ArchiveReceipt;
    },
    async operation(
      uploadId: string,
      action: "activate" | "rollback" | "finalize",
      expected?: Pick<ArchiveReceipt, "path" | "revision">,
    ) {
      const result = await request(`/v1/uploads/${uploadId}/${action}`, {
        method: "POST",
      });
      const states =
        action === "activate"
          ? ["active", "finalized"]
          : action === "rollback"
            ? ["rolled_back"]
            : ["finalized"];
      if (
        result.uploadId !== uploadId ||
        !parseArchivePath(result.path) ||
        !/^[a-f0-9]{64}$/.test(String(result.revision)) ||
        !states.includes(String(result.state)) ||
        (expected &&
          (result.path !== expected.path ||
            result.revision !== expected.revision))
      )
        throw new ArchiveServiceError(
          "The archive returned an invalid transaction receipt. Ask the administrator to check this pending upload before retrying.",
        );
      return result as ArchiveReceipt;
    },
  };
}
