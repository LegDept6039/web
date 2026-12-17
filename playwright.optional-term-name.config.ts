import { defineConfig } from "@playwright/test";
import base from "./playwright.terms.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");

export default defineConfig({
  ...base,
  testMatch: ["optional-term-name.spec.ts"],
  outputDir: "test-results/optional-term-name",
  use: { ...base.use, baseURL: "http://127.0.0.1:3034" },
  webServer: {
    ...server,
    env: { ...server.env, PORTAL_OPTIONAL_TERM_NAME_TEST_FIXTURE: "1" },
    command: "npm run start -- --hostname 127.0.0.1 --port 3034",
    url: "http://127.0.0.1:3034/login",
  },
});
