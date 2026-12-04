import { defineConfig } from "@playwright/test";
import base from "./playwright.archive-upload.config";

export default defineConfig({
  ...base,
  testMatch: ["archive-public-documents.spec.ts"],
  outputDir: "test-results/archive-public",
});
