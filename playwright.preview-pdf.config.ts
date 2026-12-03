import { defineConfig } from "@playwright/test";
import base from "./playwright.administration.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");

const cases = [
  {
    port: 3051,
    environment: "preview",
    pdf: "https://test-archive.example.test/RN2212026.pdf",
  },
  { port: 3052, environment: "preview", pdf: "" },
  { port: 3053, environment: "preview", pdf: "javascript:invalid" },
  {
    port: 3054,
    environment: "production",
    pdf: "https://test-archive.example.test/RN2212026.pdf",
  },
];

export default defineConfig({
  ...base,
  testMatch: ["preview-pdf.spec.ts"],
  testIgnore: ["**/data/**"],
  outputDir: "test-results/preview-pdf",
  use: { ...base.use, baseURL: "http://127.0.0.1:3051" },
  webServer: cases.map(({ port, environment, pdf }) => ({
    ...server,
    command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/legislative/resolutions`,
    env: {
      ...server.env,
      VERCEL_ENV: environment,
      ARCHIVE_TEST_PDF_URL: pdf,
      PORTAL_RESOLUTION_ARCHIVE_TEST_FIXTURE: "1",
      PORTAL_PREVIEW_PDF_TEST_FIXTURE: "1",
      RESOLUTION_ARCHIVE_FIXTURE_STATE: "tmp/preview-pdf-state.json",
      NODE_OPTIONS: "--import=./tests/fixtures/preview-pdf.mjs",
    },
  })),
});
