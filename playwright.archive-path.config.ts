import { defineConfig } from "@playwright/test";
import base from "./playwright.administration.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");
const cases = [
  {
    port: 3061,
    environment: "preview",
    baseUrl: "https://test-archive.example.test/office-public",
  },
  {
    port: 3062,
    environment: "preview",
    baseUrl: "https://changed-archive.example.test/second-root",
  },
  {
    port: 3063,
    environment: "production",
    baseUrl: "https://test-archive.example.test/office-public",
  },
];
export default defineConfig({
  ...base,
  testMatch: ["archive-path.spec.ts"],
  testIgnore: ["**/data/**"],
  outputDir: "test-results/archive-path",
  use: { ...base.use, baseURL: "http://127.0.0.1:3061" },
  webServer: cases.map(({ port, environment, baseUrl }) => ({
    ...server,
    command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/login`,
    env: {
      ...server.env,
      VERCEL_ENV: environment,
      ARCHIVE_BASE_URL: baseUrl,
      ARCHIVE_TEST_PDF_URL: "",
      PORTAL_MASS_MOTION_TEST_FIXTURE: "1",
      PORTAL_ARCHIVE_PATH_TEST_FIXTURE: "1",
      ARCHIVE_PATH_FIXTURE_STATE: "tmp/archive-path-fixture-state.json",
      NODE_OPTIONS: "--import=./tests/fixtures/archive-path.mjs",
    },
  })),
});
