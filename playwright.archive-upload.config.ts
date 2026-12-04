import { defineConfig } from "@playwright/test";
import base from "./playwright.administration.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");
export default defineConfig({
  ...base,
  testMatch: ["archive-upload.spec.ts"],
  testIgnore: ["**/data/**"],
  outputDir: "test-results/archive-upload",
  use: { ...base.use, baseURL: "http://127.0.0.1:3064" },
  webServer: {
    ...server,
    command:
      "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3064",
    url: "http://127.0.0.1:3064/login",
    env: {
      ...server.env,
      VERCEL_ENV: "preview",
      ARCHIVE_BASE_URL: "https://reader.example.test",
      ARCHIVE_UPLOAD_URL: "https://writer.example.test",
      ARCHIVE_UPLOAD_TOKEN: "fixture_archive_upload_token_1234567890",
      ARCHIVE_TEST_PDF_URL: "",
      PORTAL_MASS_MOTION_TEST_FIXTURE: "1",
      PORTAL_ARCHIVE_PATH_TEST_FIXTURE: "1",
      PORTAL_ARCHIVE_UPLOAD_TEST_FIXTURE: "1",
      ARCHIVE_PATH_FIXTURE_STATE: "tmp/archive-upload-fixture-state.json",
      ARCHIVE_UPLOAD_FIXTURE_OUTPUT: "tmp/archive-upload-fixture-output.json",
      NODE_OPTIONS: "--import=./tests/fixtures/archive-upload.mjs",
    },
  },
});
