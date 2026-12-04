import { test, expect } from "@playwright/test";
import { expectedArchiveDocumentPath } from "../../lib/legislative/archive-path";
import { archiveUploadConfig } from "../../lib/legislative/archive-upload-config";
import {
  archiveService,
  ArchiveServiceError,
} from "../../lib/legislative/archive-upload-protocol";

const path = "Resolution/2026/RN2212026.pdf";
const revision = "a".repeat(64);
const uploadId = "00000000-0000-4000-8000-000000000221";
const token = "fixture_archive_writer_token_1234567890";
const environment = {
  VERCEL_ENV: "production",
  ARCHIVE_BASE_URL: "https://reader.example.test/public",
  ARCHIVE_UPLOAD_URL: "https://writer.example.test",
  ARCHIVE_UPLOAD_TOKEN: token,
};
const config = { origin: environment.ARCHIVE_UPLOAD_URL, token };

test("automatic archive names retain official zeros and include the year once", () => {
  for (const [collection, number, expected] of [
    ["resolutions", "221", path],
    ["resolutions", "221-2026", path],
    ["resolutions", "232-2026", "Resolution/2026/RN2322026.pdf"],
    ["resolutions", "  001-2026  ", "Resolution/2026/RN0012026.pdf"],
    ["resolutions", "Resolution No. 001-2026", "Resolution/2026/RN0012026.pdf"],
    ["ordinances", "048-2026", "Ordinance/2026/ON0482026.pdf"],
    [
      "ordinances",
      "Ordinance No. 078-A-2026",
      "Ordinance/2026/ON078-A2026.pdf",
    ],
    ["ordinances", "AO03-2026", "Ordinance/2026/ONAO032026.pdf"],
  ] as const)
    expect(expectedArchiveDocumentPath(collection, 2026, number), number).toBe(
      expected,
    );
  expect(expectedArchiveDocumentPath("ordinances", 2025, "004-2025")).toBe(
    "Ordinance/2025/ON0042025.pdf",
  );
});

test("automatic destinations reject unsafe numbers and mismatched years without guessing", () => {
  for (const number of [
    "",
    "   ",
    "../221",
    "221/2026",
    "221\\2026",
    "221.pdf",
    "221..2",
    "221?replace=true",
    "221#other",
    "221%2fother",
    "221:other",
    "221--A",
    "-221",
    "221-",
    "221 2",
    "AO #2-2026",
    "221-2025",
    "221-2026\n",
    "\r221-2026",
    "221\u0000",
    "a".repeat(81),
  ])
    expect(
      () => expectedArchiveDocumentPath("resolutions", 2026, number),
      JSON.stringify(number),
    ).toThrow();
  expect(() =>
    expectedArchiveDocumentPath("resolutions", 2026, "221-2025"),
  ).toThrow(/year.*match/i);
  for (const year of [0, 999, 10000, 2026.1, NaN, Infinity])
    expect(() =>
      expectedArchiveDocumentPath("resolutions", year, "221"),
    ).toThrow();
});

test("archive writer configuration is server-only HTTPS on a separate origin", () => {
  expect(archiveUploadConfig(environment)).toEqual(config);
  expect(
    archiveUploadConfig({ ...environment, VERCEL_ENV: "preview" }),
  ).toEqual(config);
  expect(
    archiveUploadConfig({
      ...environment,
      ARCHIVE_UPLOAD_URL: `${config.origin}/`,
    }),
  ).toEqual(config);
  for (const ARCHIVE_UPLOAD_URL of [
    undefined,
    "",
    "http://writer.example.test",
    "//writer.example.test",
    "javascript:alert(1)",
    "https://user:password@writer.example.test",
    "https://writer.example.test/upload",
    "https://writer.example.test?token=x",
    "https://writer.example.test/#fragment",
    "https://writer.example.test/a%2fb",
    "https://writer.example.test\\other",
    "https://writer.example.test /",
    "https://reader.example.test",
    "https://READER.example.test/",
  ])
    expect(
      archiveUploadConfig({ ...environment, ARCHIVE_UPLOAD_URL }),
      String(ARCHIVE_UPLOAD_URL),
    ).toBeUndefined();
  for (const ARCHIVE_BASE_URL of [undefined, "", "http://reader.example.test"])
    expect(
      archiveUploadConfig({ ...environment, ARCHIVE_BASE_URL }),
    ).toBeUndefined();
  expect(
    archiveUploadConfig({ ...environment, VERCEL_ENV: "development" }),
  ).toBeUndefined();
});

test("writer credentials reject weak, malformed or whitespace-padded tokens", () => {
  for (const ARCHIVE_UPLOAD_TOKEN of [
    undefined,
    "",
    "a".repeat(31),
    "a".repeat(257),
    ` ${token}`,
    `${token} `,
    `${token}\n`,
    `${token}:`,
    `${token}/`,
    `${token}=`,
  ])
    expect(
      archiveUploadConfig({ ...environment, ARCHIVE_UPLOAD_TOKEN }),
      JSON.stringify(ARCHIVE_UPLOAD_TOKEN),
    ).toBeUndefined();
  for (const ARCHIVE_UPLOAD_TOKEN of ["a".repeat(32), "_A-9".repeat(64)])
    expect(
      archiveUploadConfig({ ...environment, ARCHIVE_UPLOAD_TOKEN })?.token,
    ).toBe(ARCHIVE_UPLOAD_TOKEN);
});

test("writer protocol sends authenticated uncached requests and validates destination receipts", async () => {
  const calls: { url: URL; init: RequestInit }[] = [];
  const bytes = new Uint8Array([37, 80, 68, 70, 45]);
  const fetcher: typeof fetch = async (url, init) => {
    const selected = new URL(String(url));
    calls.push({ url: selected, init: init! });
    if (selected.pathname === "/v1/files")
      return Response.json({ path, exists: true, revision });
    if (init?.method === "PUT")
      return Response.json({ uploadId, path, revision });
    const state = selected.pathname.endsWith("/activate")
      ? "active"
      : selected.pathname.endsWith("/rollback")
        ? "rolled_back"
        : "finalized";
    return Response.json({ uploadId, path, revision, state });
  };
  const service = archiveService(config, fetcher);
  expect(await service.inspect(path)).toEqual({ path, exists: true, revision });
  expect(await service.stage(uploadId, path, revision, bytes)).toMatchObject({
    uploadId,
    path,
    revision,
  });
  for (const action of ["activate", "rollback", "finalize"] as const)
    await service.operation(uploadId, action, { path, revision });
  expect(calls).toHaveLength(5);
  expect(calls[0].url.pathname).toBe("/v1/files");
  expect(calls[0].url.searchParams.get("path")).toBe(path);
  expect(calls[1].url.pathname).toBe(`/v1/uploads/${uploadId}`);
  expect(calls[1].url.searchParams.get("path")).toBe(path);
  expect(calls[1].url.searchParams.get("expected")).toBe(revision);
  expect(calls[1].init.method).toBe("PUT");
  expect(new Headers(calls[1].init.headers).get("content-type")).toBe(
    "application/pdf",
  );
  expect(Array.from(calls[1].init.body as Uint8Array)).toEqual(
    Array.from(bytes),
  );
  for (const [index, action] of [
    "activate",
    "rollback",
    "finalize",
  ].entries()) {
    expect(calls[index + 2].url.pathname).toBe(
      `/v1/uploads/${uploadId}/${action}`,
    );
    expect(calls[index + 2].init.method).toBe("POST");
  }
  for (const { url, init } of calls) {
    expect(url.origin).toBe(config.origin);
    expect(url.href).not.toContain(token);
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${token}`,
    );
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  }
});

for (const collection of ["minutes", "agenda"] as const) {
  test(`${collection} uploads retain their date destination throughout the transaction`, async () => {
    const selectedPath = expectedArchiveDocumentPath(
      collection,
      2026,
      "2026-10-19",
    );
    const otherPath = expectedArchiveDocumentPath(
      collection === "minutes" ? "agenda" : "minutes",
      2026,
      "2026-10-19",
    );
    const calls: URL[] = [];
    let returnedPath = selectedPath;
    const fetcher: typeof fetch = async (url, init) => {
      const selected = new URL(String(url));
      calls.push(selected);
      if (selected.pathname === "/v1/files")
        return Response.json({
          path: returnedPath,
          exists: false,
          revision: null,
        });
      const state = init?.method === "PUT"
        ? "staged"
        : selected.pathname.endsWith("/activate")
          ? "active"
          : "finalized";
      return Response.json({ uploadId, path: returnedPath, revision, state });
    };
    const service = archiveService(config, fetcher);
    expect(await service.inspect(selectedPath)).toEqual({
      path: selectedPath,
      exists: false,
      revision: null,
    });
    const receipt = await service.stage(
      uploadId,
      selectedPath,
      "absent",
      new Uint8Array([37, 80, 68, 70, 45]),
    );
    await service.operation(uploadId, "activate", receipt);
    await service.operation(uploadId, "finalize", receipt);
    expect(calls[0].searchParams.get("path")).toBe(selectedPath);
    expect(calls[1].searchParams.get("path")).toBe(selectedPath);
    expect(calls[1].searchParams.get("expected")).toBe("absent");

    // Minutes and Agenda on the same date are separate attachment bindings.
    // An otherwise valid writer response must not substitute the other type.
    returnedPath = otherPath;
    await expect(service.inspect(selectedPath)).rejects.toBeInstanceOf(
      ArchiveServiceError,
    );
    await expect(
      service.stage(uploadId, selectedPath, "absent", new Uint8Array([37])),
    ).rejects.toBeInstanceOf(ArchiveServiceError);
    await expect(
      service.operation(uploadId, "activate", receipt),
    ).rejects.toBeInstanceOf(ArchiveServiceError);
  });
}

test("file existence checks accept only an exact path and valid revision state", async () => {
  let payload: unknown = { path, exists: false, revision: null };
  const fetcher: typeof fetch = async () => Response.json(payload);
  const service = archiveService(config, fetcher);
  expect(await service.inspect(path)).toEqual(payload);
  for (const invalid of [
    null,
    [],
    "ok",
    1,
    {},
    { path, exists: false },
    { path: "Resolution/2026/Other.pdf", exists: true, revision },
    { path, exists: "true", revision },
    { path, exists: true, revision: null },
    { path, exists: true, revision: "a".repeat(63) },
    { path, exists: true, revision: "A".repeat(64) },
    { path, exists: false, revision },
  ]) {
    payload = invalid;
    await expect(
      service.inspect(path),
      JSON.stringify(invalid),
    ).rejects.toBeInstanceOf(ArchiveServiceError);
  }
});

test("upload receipts cannot substitute another upload, path or revision", async () => {
  let payload: unknown;
  const fetcher: typeof fetch = async () => Response.json(payload);
  const service = archiveService(config, fetcher);
  for (const invalid of [
    null,
    [],
    "ok",
    {},
    { uploadId, path },
    { uploadId: "other", path, revision },
    { uploadId, path: "Ordinance/2026/ON2212026.pdf", revision },
    { uploadId, path, revision: "not-a-digest" },
    { uploadId, path, revision: `${revision}\n` },
  ]) {
    payload = invalid;
    await expect(
      service.stage(uploadId, path, "missing", new Uint8Array([37])),
    ).rejects.toBeInstanceOf(ArchiveServiceError);
  }
});

test("archive operations require matching receipts and the completed state for their action", async () => {
  let payload: unknown;
  const fetcher: typeof fetch = async () => Response.json(payload);
  const service = archiveService(config, fetcher);
  const expected = { path, revision };
  for (const [action, states] of [
    ["activate", ["active", "finalized"]],
    ["rollback", ["rolled_back"]],
    ["finalize", ["finalized"]],
  ] as const) {
    for (const state of states) {
      payload = { uploadId, path, revision, state };
      expect(await service.operation(uploadId, action, expected)).toEqual(
        payload,
      );
    }
    const validState = states[0];
    for (const invalid of [
      {},
      { uploadId, path, revision },
      { uploadId: "other", path, revision, state: validState },
      {
        uploadId,
        path: "Resolution/2026/../RN2212026.pdf",
        revision,
        state: validState,
      },
      {
        uploadId,
        path: "Resolution/2026/RN2322026.pdf",
        revision,
        state: validState,
      },
      { uploadId, path, revision: "b".repeat(64), state: validState },
      { uploadId, path, revision: `${revision}\n`, state: validState },
      { uploadId, path, revision: null, state: validState },
      { uploadId, path, revision, state: "staged" },
      { uploadId, path, revision, state: "activating" },
      { uploadId, path, revision, state: "rolling_back" },
      { uploadId, path, revision, state: "conflicted" },
      { uploadId, path, revision, state: "complete" },
      {
        uploadId,
        path,
        revision,
        state: validState === "rolled_back" ? "active" : "rolled_back",
      },
    ]) {
      payload = invalid;
      await expect(
        service.operation(uploadId, action, expected),
        `${action}: ${JSON.stringify(invalid)}`,
      ).rejects.toBeInstanceOf(ArchiveServiceError);
    }
  }
  // Recovery calls may not know the staged hash after a lost response, but
  // still need a canonical path, exact upload ID and completed action state.
  payload = {
    uploadId,
    path: "Resolution/2026/RN2322026.pdf",
    revision,
    state: "rolled_back",
  };
  expect(await service.operation(uploadId, "rollback")).toEqual(payload);
  payload = {
    uploadId,
    path: "https://writer.example.test/secret.pdf",
    revision,
    state: "rolled_back",
  };
  await expect(service.operation(uploadId, "rollback")).rejects.toBeInstanceOf(
    ArchiveServiceError,
  );
});

test("HTTP and network failures disclose no upstream bodies or server credentials", async () => {
  for (const status of [
    301, 302, 401, 403, 404, 409, 413, 422, 500, 502, 503,
  ]) {
    const fetcher: typeof fetch = async () =>
      new Response(
        `<html>private path /mnt/archive and token ${token}</html>`,
        { status, headers: { Location: "https://untrusted.example.test" } },
      );
    const service = archiveService(config, fetcher);
    try {
      await service.operation(uploadId, "activate");
      throw new Error("Expected an archive service failure");
    } catch (error) {
      expect(error).toBeInstanceOf(ArchiveServiceError);
      expect((error as ArchiveServiceError).status).toBe(status);
      expect((error as Error).message).not.toContain(token);
      expect((error as Error).message).not.toContain("/mnt/archive");
      expect((error as Error).message).not.toContain("<html>");
      if (status === 409)
        expect((error as Error).message).toMatch(
          /explicitly confirm replacement/i,
        );
    }
  }
  const failedFetch: typeof fetch = async () => {
    throw new Error(`Network failure with ${token}`);
  };
  await expect(
    archiveService(config, failedFetch).inspect(path),
  ).rejects.toThrow(/previous attachment has been kept/i);
  await expect(
    archiveService(config, failedFetch).inspect(path),
  ).rejects.not.toThrow(token);
  const htmlFetch: typeof fetch = async () =>
    new Response("<html>login</html>");
  await expect(
    archiveService(config, htmlFetch).operation(uploadId, "rollback"),
  ).rejects.toBeInstanceOf(ArchiveServiceError);
  for (const payload of [null, [], "ok", 1]) {
    const invalidFetch: typeof fetch = async () => Response.json(payload);
    await expect(
      archiveService(config, invalidFetch).operation(uploadId, "finalize"),
    ).rejects.toBeInstanceOf(ArchiveServiceError);
  }
});
