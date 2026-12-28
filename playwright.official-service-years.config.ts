import { defineConfig } from "@playwright/test";
import base from "./playwright.terms.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Fixture server required");

export default defineConfig({
  ...base,
  testMatch: ["official-service-years.spec.ts"],
  outputDir: "test-results/official-service-years",
  use: { ...base.use, baseURL: "http://127.0.0.1:3026" },
  webServer: {
    ...server,
    env: { ...server.env, PORTAL_OFFICIAL_SERVICE_YEARS_TEST_FIXTURE: "1" },
    command: "npm run start -- --hostname 127.0.0.1 --port 3026",
    url: "http://127.0.0.1:3026/login",
  },
});
