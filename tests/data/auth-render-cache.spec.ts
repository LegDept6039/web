import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type * as Auth from "../../lib/auth/server";
async function redirectMessage(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("Expected a redirect");
}

function harness() {
  const state = {
    signedIn: true,
    active: true,
    session: true,
    reset: false,
    ready: true,
    role: "staff",
    checks: 0,
  };
  let scope = new Map<unknown, unknown>();
  const client = {
    auth: {
      async getUser() {
        state.checks++;
        return {
          data: { user: state.signedIn ? { id: "staff" } : null },
          error: null,
        };
      },
    },
  };
  const dependencies: Record<string, unknown> = {
    "server-only": {},
    react: {
      cache: (fn: () => unknown) => () => {
        if (!scope.has(fn)) scope.set(fn, fn());
        return scope.get(fn);
      },
    },
    "./staff-session": { staffSession: async () => state.session },
    "@supabase/ssr": { createServerClient: () => client },
    "next/headers": {
      cookies: async () => ({ getAll: () => [], set: () => {} }),
    },
    "next/navigation": {
      redirect: (path: string) => {
        throw new Error(`REDIRECT ${path}`);
      },
    },
    "./config": {
      authConfig: () => ({ url: "https://fixture.test", key: "public" }),
    },
    "./resolve-staff": {
      resolveStaff: async () => ({
        ok: state.active,
        profile: { role: state.role },
      }),
    },
    "./diagnostics": { authDiagnostic: () => {}, errorCode: () => "" },
    "./password-reset": {
      passwordResetStatus: async () => ({
        required: state.reset,
        ready: state.ready,
      }),
    },
  };
  const exports = {};
  runInNewContext(
    ts.transpileModule(readFileSync("lib/auth/server.ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      process,
      require(name: string) {
        if (!(name in dependencies))
          throw new Error(`Unexpected import ${name}`);
        return dependencies[name];
      },
    },
  );
  return {
    auth: exports as typeof Auth,
    state,
    newRequest: () => {
      scope = new Map();
    },
  };
}

test("layout, shell and page share render checks while role redirects remain per caller", async () => {
  const { auth, state } = harness();
  const [page, shell] = await Promise.all([
    auth.requireStaff(),
    auth.currentStaff(),
  ]);
  expect(page).toBe(shell);
  expect(state.checks).toBe(1);
  expect(await redirectMessage(auth.requireStaff(true))).toBe(
    "REDIRECT /admin",
  );
  expect(state.checks).toBe(1);
});

test("each new render sees revocation and missing sessions", async () => {
  const { auth, state, newRequest } = harness();
  expect(await auth.currentStaff()).not.toBeNull();
  state.active = false;
  newRequest();
  expect(await redirectMessage(auth.requireStaff())).toBe("REDIRECT /login");
  state.active = true;
  state.session = false;
  newRequest();
  expect(await auth.currentStaff()).toBeNull();
  expect(state.checks).toBe(3);
});

test("write actions bypass render memoization and see changed permissions immediately", async () => {
  const { auth, state } = harness();
  expect(await auth.currentStaff()).not.toBeNull();
  state.active = false;
  expect(await auth.currentStaff(true)).toBeNull();
  expect(await redirectMessage(auth.requireStaff(false, true))).toBe(
    "REDIRECT /login",
  );
  expect(state.checks).toBe(3);
});

test("forced reset is enforced even when the first render caller did not request a redirect", async () => {
  const { auth, state } = harness();
  state.reset = true;
  expect(await auth.currentStaff()).toBeNull();
  expect(await redirectMessage(auth.requireStaff())).toBe(
    "REDIRECT /change-password",
  );
  expect(state.checks).toBe(1);
});

test("unsigned and unavailable password protection never receive a staff context", async () => {
  const { auth, state, newRequest } = harness();
  state.signedIn = false;
  expect(await redirectMessage(auth.requireStaff())).toBe("REDIRECT /login");
  state.signedIn = true;
  state.ready = false;
  newRequest();
  expect(await auth.currentStaff()).toBeNull();
});
