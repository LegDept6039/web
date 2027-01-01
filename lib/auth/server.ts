import "server-only";
import { cache } from "react";
import { staffSession } from "./staff-session";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfig } from "./config";
import { resolveStaff } from "./resolve-staff";
import { authDiagnostic, errorCode } from "./diagnostics";
import { passwordResetStatus } from "./password-reset";

export async function authClient(writable = false) {
  const config = authConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        // Proxy refreshes render-time sessions; actions may write cookies.
        if (writable)
          values.forEach(({ name, value, options }) =>
            jar.set(name, value, options),
          );
      },
    },
  });
}

export async function authenticatedStaffState(writable = false) {
  const client = await authClient(writable);
  if (!client) return null;
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) {
    if (error && error.name !== "AuthSessionMissingError")
      authDiagnostic("session", {
        outcome: "auth_error",
        code: errorCode(error),
        status: error.status,
      });
    return null;
  }
  try {
    return { client, user, passwordStatus: await passwordResetStatus(client) };
  } catch {
    authDiagnostic("session", { outcome: "password_protection_unavailable" });
    return null;
  }
}

async function loadCurrentStaff(writable: boolean) {
  const state = await authenticatedStaffState(writable);
  if (!state) return { staff: null, resetRequired: false };
  const { client, user, passwordStatus } = state;
  if (passwordStatus.required) {
    return { staff: null, resetRequired: true };
  }
  if (!passwordStatus.ready || !(await staffSession(client)))
    return { staff: null, resetRequired: false };
  const resolved = await resolveStaff(client, user.id);
  if (!resolved.ok) return { staff: null, resetRequired: false };
  return {
    staff: { client, user, profile: resolved.profile },
    resetRequired: false,
  };
}

// Share verified identity only within this server render. Actions still perform
// fresh checks and may write refreshed cookies; nothing survives a request.
const renderStaff = cache(() => loadCurrentStaff(false));
export async function currentStaff(writable = false, redirectReset = false) {
  const result = await (writable ? loadCurrentStaff(true) : renderStaff());
  if (result.resetRequired && redirectReset) redirect("/change-password");
  return result.staff;
}

export async function requireStaff(superadmin = false, writable = false) {
  const staff = await currentStaff(writable, true);
  if (!staff) redirect("/login");
  if (superadmin && staff.profile.role !== "superadmin") redirect("/admin");
  return staff;
}
