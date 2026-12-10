import { defineConfig } from "@playwright/test";
import base from "./playwright.administration.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");

export default defineConfig({
  ...base,
  testMatch: ["automatic-archive-lookup.spec.ts"],
  testIgnore: ["**/data/**"],
  outputDir: "test-results/automatic-archive",
  use: { ...base.use, baseURL: "http://127.0.0.1:3065" },
  webServer: {
    ...server,
    command:
      "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3065",
    url: "http://127.0.0.1:3065/login",
    env: {
      ...server.env,
      VERCEL_ENV: "production",
      ARCHIVE_BASE_URL: "https://reader.example.test",
      ARCHIVE_TEST_PDF_URL: "",
      PORTAL_MASS_MOTION_TEST_FIXTURE: "1",
      PORTAL_ARCHIVE_PATH_TEST_FIXTURE: "1",
      PORTAL_AUTOMATIC_ARCHIVE_TEST_FIXTURE: "1",
      ARCHIVE_PATH_FIXTURE_STATE: "tmp/automatic-archive-fixture-state.json",
      AUTOMATIC_ARCHIVE_FIXTURE_LOG:
        "tmp/automatic-archive-fixture-calls.jsonl",
      NODE_OPTIONS: "--import=./tests/fixtures/archive-path.mjs",
    },
  },
});
