import { defineConfig } from "@playwright/test";
import base from "./playwright.mass-motion.config";

export default defineConfig({
  ...base,
  testMatch: ["two-coauthors.spec.ts"],
  outputDir: "test-results/two-coauthors",
});
