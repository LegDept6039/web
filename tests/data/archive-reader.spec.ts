import { expect, test } from "@playwright/test";
import {
  isArchivePdfAvailable,
  publicArchivePdfUrl,
} from "../../lib/legislative/archive-reader";

const environment = {
  VERCEL_ENV: "preview",
  ARCHIVE_BASE_URL: "https://reader.example.test",
};

test("explicit PDF availability checks anonymously without downloading or caching the file", async () => {
  const url =
    "https://reader.example.test/Resolution/2026/Original%20(signed).PDF";
  let requested: { url: string; init?: RequestInit } | undefined;
  const reader: typeof fetch = async (input, init) => {
    requested = { url: String(input), init };
    return new Response(null, {
      headers: { "Content-Type": "Application/PDF; charset=binary" },
    });
  };
  expect(await isArchivePdfAvailable(url, reader)).toBe(true);
  expect(requested?.url).toBe(url);
  expect(requested?.init).toMatchObject({
    method: "HEAD",
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
  });
  expect(requested?.init?.signal).toBeInstanceOf(AbortSignal);
  expect(requested?.init?.body).toBeUndefined();
  expect([...new Headers(requested?.init?.headers)]).toEqual([
    ["accept", "application/pdf"],
  ]);
});

test("explicit PDF availability rejects missing files, HTML, redirects and connection failures", async () => {
  const url = "https://reader.example.test/Resolution/2026/RN2212026.pdf";
  for (const status of [401, 404, 503, 302, 206]) {
    expect(
      await isArchivePdfAvailable(
        url,
        async () =>
          new Response(null, {
            status,
            headers: { "Content-Type": "application/pdf" },
          }),
      ),
    ).toBe(false);
  }
  expect(
    await isArchivePdfAvailable(
      url,
      async () =>
        new Response(null, { headers: { "Content-Type": "text/html" } }),
    ),
  ).toBe(false);
  expect(
    await isArchivePdfAvailable(url, async () => {
      throw new Error("Reader connection failed");
    }),
  ).toBe(false);
});

test("numbered records discover their exact PDF anonymously without saving a binding", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const reader: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init! });
    return new Response(null, {
      headers: { "Content-Type": "application/pdf" },
    });
  };
  for (const number of ["001", "001-2026"]) {
    expect(
      await publicArchivePdfUrl(
        undefined,
        "resolutions",
        2026,
        number,
        environment,
        reader,
      ),
    ).toBe("https://reader.example.test/Resolution/2026/RN0012026.pdf");
  }
  expect(
    await publicArchivePdfUrl(
      null,
      "ordinances",
      2026,
      "003",
      environment,
      reader,
    ),
  ).toBe("https://reader.example.test/Ordinance/2026/ON0032026.pdf");
  for (const { init } of calls) {
    expect(init.method).toBe("HEAD");
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe("error");
    expect(init.credentials).toBe("omit");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.body).toBeUndefined();
    expect([...new Headers(init.headers)]).toEqual([
      ["accept", "application/pdf"],
    ]);
  }
});

test("a file added after the record appears on the next lookup with no positive or negative cache", async () => {
  let exists = false;
  let checks = 0;
  const reader: typeof fetch = async () => {
    checks++;
    return new Response(null, {
      status: exists ? 200 : 404,
      headers: { "Content-Type": exists ? "application/pdf" : "text/html" },
    });
  };
  const lookup = () =>
    publicArchivePdfUrl(null, "resolutions", 2026, "001", environment, reader);
  expect(await lookup()).toBeUndefined();
  exists = true;
  expect(await lookup()).toBe(
    "https://reader.example.test/Resolution/2026/RN0012026.pdf",
  );
  exists = false;
  expect(await lookup()).toBeUndefined();
  expect(checks).toBe(3);
});

test("an explicit attachment overrides automatic names and invalid explicit paths do not fall through", async () => {
  let calls = 0;
  const reader: typeof fetch = async () => {
    calls++;
    throw new Error("NAS unavailable");
  };
  expect(
    await publicArchivePdfUrl(
      "Resolution/2026/Original (signed).PDF",
      "resolutions",
      2026,
      "001",
      environment,
      reader,
    ),
  ).toBe("https://reader.example.test/Resolution/2026/Original%20(signed).PDF");
  for (const path of ["../private.pdf", "Resolution/2025/RN0012025.pdf", " "]) {
    expect(
      await publicArchivePdfUrl(
        path,
        "resolutions",
        2026,
        "001",
        environment,
        reader,
      ),
    ).toBeUndefined();
  }
  expect(calls).toBe(0);
});

test("missing, denied, pending, redirected and non-PDF responses do not create empty viewers", async () => {
  for (const status of [401, 404, 503, 302, 206]) {
    expect(
      await publicArchivePdfUrl(
        null,
        "resolutions",
        2026,
        "001",
        environment,
        async () =>
          new Response(null, {
            status,
            headers: { "Content-Type": "application/pdf" },
          }),
      ),
    ).toBeUndefined();
  }
  expect(
    await publicArchivePdfUrl(
      null,
      "resolutions",
      2026,
      "001",
      environment,
      async () =>
        new Response(null, { headers: { "Content-Type": "text/html" } }),
    ),
  ).toBeUndefined();
  expect(
    await publicArchivePdfUrl(
      null,
      "resolutions",
      2026,
      "001",
      environment,
      async () => {
        throw new Error("Reader request timed out");
      },
    ),
  ).toBeUndefined();
});

test("invalid identities and disabled environments cannot trigger an archive request", async () => {
  let calls = 0;
  const reader: typeof fetch = async () => {
    calls++;
    return new Response(null, {
      headers: { "Content-Type": "application/pdf" },
    });
  };
  for (const number of ["001-2025", "../001", "001\n", ""]) {
    expect(
      await publicArchivePdfUrl(
        null,
        "resolutions",
        2026,
        number,
        environment,
        reader,
      ),
    ).toBeUndefined();
  }
  for (const config of [
    { ...environment, VERCEL_ENV: "development" },
    { ...environment, ARCHIVE_BASE_URL: "" },
    {
      ...environment,
      ARCHIVE_BASE_URL: "https://user:secret@reader.example.test",
    },
  ]) {
    expect(
      await publicArchivePdfUrl(
        null,
        "resolutions",
        2026,
        "001",
        config,
        reader,
      ),
    ).toBeUndefined();
  }
  expect(calls).toBe(0);
});
