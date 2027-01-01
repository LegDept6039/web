// Production Next server with in-process synthetic Supabase transport, never hosted credentials.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
const [phase = "baseline", port = "3055"] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(phase) || !/^\d{4,5}$/.test(port))
  throw new Error("Invalid measurement arguments.");
const directory = path.resolve("outputs/performance-audit-20261229");
mkdirSync(directory, { recursive: true });
const log = path.join(directory, `${phase}-server-fetches.ndjson`);
writeFileSync(log, "");
const child = spawn(
  process.execPath,
  [
    "--import",
    "./scripts/performance/audit-fetch-profile.mjs",
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    port,
  ],
  {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      NODE_OPTIONS: "",
      CONTENT_SOURCE: "supabase",
      SUPABASE_URL: "https://fixture.supabase.test",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_fixture_test",
      PORTAL_AUTH_TEST_FIXTURE: "1",
      PORTAL_PERFORMANCE_TEST_FIXTURE: "1",
      PERFORMANCE_AUDIT_LOG: log,
      PERFORMANCE_AUDIT_DELAY_MS: "35",
    },
  },
);
console.log(
  `Audit fixture Next PID ${child.pid}; phase ${phase}; port ${port}`,
);
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
