import { defineConfig } from "@playwright/test";
import administration from "./playwright.administration.config";

const server = administration.webServer;
if (!server || Array.isArray(server))
  throw new Error("Expected one administration fixture server.");

export default defineConfig({
  ...administration,
  testMatch: ["sessions-pagination.spec.ts"],
  outputDir: "test-results/sessions-pagination",
  use: { ...administration.use, baseURL: "http://127.0.0.1:3026" },
  webServer: {
    ...server,
    command: "npm run start -- --hostname 127.0.0.1 --port 3026",
    url: "http://127.0.0.1:3026/legislative/sessions",
    env: {
      ...server.env,
      PORTAL_PAGINATION_TEST_FIXTURE: "1",
    },
  },
});
