import { defineConfig } from "@playwright/test";
import base from "./playwright.public.config";

const server = base.webServer;
if (!server || Array.isArray(server))
  throw new Error("Public test server required");

export default defineConfig({
  ...base,
  testMatch: "document-view.spec.ts",
  outputDir: "test-results/document-view",
  use: { ...base.use, baseURL: "http://127.0.0.1:3050" },
  webServer: {
    ...server,
    command:
      "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3050",
    url: "http://127.0.0.1:3050/legislative/ordinances",
  },
});
