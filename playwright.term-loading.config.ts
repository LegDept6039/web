import { defineConfig } from "@playwright/test";
import legislative from "./playwright.legislative.config";

const server = legislative.webServer;
if (!server || Array.isArray(server))
  throw new Error("Expected one Legislative fixture server.");

export default defineConfig({
  ...legislative,
  testMatch: ["term-switch-loading.spec.ts"],
  outputDir: "test-results/term-loading",
  use: { ...legislative.use, baseURL: "http://127.0.0.1:3027" },
  webServer: {
    ...server,
    command: "npm run start -- --hostname 127.0.0.1 --port 3027",
    url: "http://127.0.0.1:3027/login",
    env: {
      ...server.env,
      PORTAL_TERM_TEST_FIXTURE: "1",
      PORTAL_TEST_TERM_DELAY_MS: "1600",
    },
  },
});
