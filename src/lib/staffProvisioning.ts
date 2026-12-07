import { supabase, supabaseEnabled, supabaseTargetMode } from "./supabaseClient";
import type { SupabaseTargetMode } from "./supabaseEnvGuard";

export interface ProvisionStaffPayload {
  action: "create_staff" | "reconcile_staff" | "approve_request" | "diagnostic" | "complete_password_change";
  email?: string;
  fullName?: string;
  role?: string;
  department?: string;
  phone?: string | null;
  requestId?: string;
  targetProfileId?: string;
}

export interface ProvisionStaffResponse {
  success: boolean;
  action: string;
  message?: string;
  staff?: {
    id: string;
    auth_uid: string;
    email: string;
    full_name: string;
    role: string;
    department?: string;
    phone?: string | null;
    is_active: boolean;
    auth_status?: string;
    must_change_password?: boolean;
  };
  tempPassword?: string;
  error?: string;
  // Diagnostic fields
  authenticated?: boolean;
  callerUserId?: string;
  callerStaffProfileFound?: boolean;
  callerRole?: string;
  callerActive?: boolean;
  adminAuthClientAvailable?: boolean;
  functionVersion?: string;
}

export interface InvokeStaffProvisionOptions {
  headers?: Record<string, string>;
  /**
   * Optional explicit primary function slug override.
   * Defaults to "super-api" in invokeStaffProvisionWithInvoker (preserving legacy alias
   * with strict HTTP 404 fallback to "staff-provision"). In live non-production environments,
   * invokeStaffProvision() targets the canonical "staff-provision" slug directly to avoid
   * browser CORS preflight rejection on an undeployed legacy "super-api" endpoint.
   */
  primaryFunction?: "super-api" | "staff-provision";
}

export interface FunctionsInvokeResult<T = unknown> {
  data: T | null;
  error: {
    name?: string;
    message?: string;
    context?: {
      status?: number;
      clone?: () => { json?: () => Promise<unknown>; text?: () => Promise<string> };
      json?: () => Promise<unknown>;
      text?: () => Promise<string>;
    } | null;
  } | null;
  response?: {
    status?: number;
    clone?: () => { json?: () => Promise<unknown>; text?: () => Promise<string> };
    json?: () => Promise<unknown>;
    text?: () => Promise<string>;
  } | null;
}

export type FunctionsInvoker = (
  functionName: string,
  options: { body: ProvisionStaffPayload; headers?: Record<string, string> }
) => Promise<FunctionsInvokeResult>;

export type CanonicalStaffAuthStatus = "not_provisioned" | "provisioned";

/**
 * Normalize legacy and canonical staff auth_status values into the authoritative
 * 2-state provisioning lifecycle:
 * - "provisioned": Supabase Auth identity exists (auth_uid present) and account is provisioned
 *   (accepts canonical "provisioned", legacy/manual-seed "active", or unset/null when linked).
 * - "not_provisioned": Missing auth_uid, explicitly "not_provisioned", or unrecognized status.
 */
export function normalizeStaffAuthStatus(
  authStatus?: string | null,
  authUid?: string | null
): CanonicalStaffAuthStatus {
  const hasUid = Boolean(authUid && authUid.trim().length > 0);
  const normalized = (authStatus || "").trim().toLowerCase();

  if (!hasUid || normalized === "not_provisioned") {
    return "not_provisioned";
  }

  if (normalized === "" || normalized === "provisioned" || normalized === "active") {
    return "provisioned";
  }

  return "not_provisioned";
}

/**
 * Canonical check used consistently across AuthContext, Team RBAC, and HR Workspace
 * to determine whether a staff profile has a valid provisioned Supabase Auth identity.
 */
export function isStaffAuthProvisioned(staff?: {
  auth_uid?: string | null;
  auth_status?: string | null;
} | null): boolean {
  if (!staff) return false;
  return normalizeStaffAuthStatus(staff.auth_status, staff.auth_uid) === "provisioned";
}

const PRODUCTION_SUITE_HOSTNAMES = new Set([
  "ablebiz.com.ng",
  "www.ablebiz.com.ng",
  "suite.ablebiz.com.ng",
]);

function isProductionSuiteOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    return PRODUCTION_SUITE_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface ResolveSuiteLoginUrlParams {
  configuredSuiteUrl?: string;
  windowOrigin?: string;
  targetMode?: SupabaseTargetMode;
}

/**
 * Resolve the environment-specific ABLEBIZ Suite login URL (/admin/login).
 * - Uses VITE_SUITE_URL when configured (e.g. https://suite.ablebiz.com.ng in split production).
 * - Otherwise uses the current environment's window.location.origin (Vercel Preview, localhost, etc.).
 * - Staging/non-production safety guard: never emits a production ablebiz.com.ng login link
 *   when targetMode !== "production", preventing accidental cross-environment redirects.
 */
export function resolveSuiteLoginUrl(params?: ResolveSuiteLoginUrlParams): string {
  const configuredRaw = (
    params?.configuredSuiteUrl !== undefined
      ? params.configuredSuiteUrl
      : (import.meta.env?.VITE_SUITE_URL as string | undefined) || ""
  )
    .trim()
    .replace(/\/+$/, "");

  const windowOrigin = (
    params?.windowOrigin !== undefined
      ? params.windowOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : ""
  )
    .trim()
    .replace(/\/+$/, "");

  const targetMode: SupabaseTargetMode = params?.targetMode ?? supabaseTargetMode;

  let baseOrigin = windowOrigin;
  if (configuredRaw) {
    const allowConfigured =
      targetMode === "production" || !isProductionSuiteOrigin(configuredRaw);
    if (allowConfigured) {
      baseOrigin = configuredRaw;
    }
  }

  return baseOrigin ? `${baseOrigin}/admin/login` : "/admin/login";
}

/**
 * Extract the numeric HTTP status code from a Supabase Functions invoke result
 * (`res.response?.status` or `FunctionsHttpError.context?.status`).
 * Never relies on string-matching error.message.
 */
export function extractFunctionsHttpStatus(res: FunctionsInvokeResult): number | null {
  const responseStatus = res?.response?.status;
  if (typeof responseStatus === "number" && Number.isFinite(responseStatus)) {
    return responseStatus;
  }
  const contextStatus = res?.error?.context?.status;
  if (typeof contextStatus === "number" && Number.isFinite(contextStatus)) {
    return contextStatus;
  }
  return null;
}

/**
 * Fallback from legacy alias "super-api" to canonical "staff-provision"
 * ONLY on an authoritative HTTP 404 Not Found status.
 * Strictly prohibits fallback on 401 (auth), 403 (authz), 400 (validation),
 * 409 (conflict), 500+ (server errors), or transport/relay failures.
 */
export function shouldFallbackToStaffProvision(res: FunctionsInvokeResult): boolean {
  if (!res?.error) return false;
  return extractFunctionsHttpStatus(res) === 404;
}

async function extractFunctionsErrorMessage(res: FunctionsInvokeResult): Promise<string> {
  const candidateResponse = res?.response || res?.error?.context;
  if (candidateResponse) {
    try {
      const readable = typeof candidateResponse.clone === "function"
        ? candidateResponse.clone()
        : candidateResponse;
      if (typeof readable.json === "function") {
        const parsed = (await readable.json()) as { error?: unknown; message?: unknown } | null;
        if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
          return parsed.error.trim();
        }
        if (parsed && typeof parsed.message === "string" && parsed.message.trim()) {
          return parsed.message.trim();
        }
      }
    } catch {
      // Ignore non-JSON or already-consumed body and fall back to error.message
    }
  }
  return res?.error?.message || "Staff provisioning service call failed.";
}

/**
 * Determine the primary Edge Function slug for a given Supabase target mode.
 * - Staging / non-production: invoke canonical "staff-provision" directly so browsers
 *   do not hit a CORS preflight failure on an undeployed legacy "super-api" slug.
 * - Production: preserve legacy "super-api" primary with strict HTTP 404 fallback to "staff-provision".
 */
export function resolvePrimaryProvisionFunction(
  targetMode: SupabaseTargetMode = supabaseTargetMode
): "super-api" | "staff-provision" {
  return targetMode === "production" ? "super-api" : "staff-provision";
}

/**
 * Testable core invoker: invokes primaryFunction (default "super-api") and falls back to
 * "staff-provision" ONLY when HTTP 404 is returned, preserving exact request payload and headers.
 */
export async function invokeStaffProvisionWithInvoker(
  invokeFn: FunctionsInvoker,
  payload: ProvisionStaffPayload,
  options?: InvokeStaffProvisionOptions
): Promise<ProvisionStaffResponse> {
  const primaryFunction = options?.primaryFunction ?? "super-api";
  const invokeOptions: { body: ProvisionStaffPayload; headers?: Record<string, string> } = {
    body: payload,
    ...(options?.headers ? { headers: { ...options.headers } } : {}),
  };

  let res = await invokeFn(primaryFunction, invokeOptions);

  if (primaryFunction === "super-api" && shouldFallbackToStaffProvision(res)) {
    res = await invokeFn("staff-provision", invokeOptions);
  }

  if (res.error) {
    const detailedMessage = await extractFunctionsErrorMessage(res);
    throw new Error(detailedMessage);
  }

  const data = res.data as ProvisionStaffResponse | null;
  if (!data?.success) {
    throw new Error(data?.error || "Staff provisioning operation unsuccessful.");
  }

  return data;
}

/**
 * Invoke the authoritative server-side Edge Function: staff-provision
 * Uses the caller's active authenticated Super Admin JWT session.
 * Never exposes service_role or privileged secrets to the browser.
 */
export async function invokeStaffProvision(
  payload: ProvisionStaffPayload,
  options?: InvokeStaffProvisionOptions
): Promise<ProvisionStaffResponse> {
  if (!supabaseEnabled || !supabase) {
    throw new Error("Supabase client is not configured.");
  }

  const primaryFunction = options?.primaryFunction ?? resolvePrimaryProvisionFunction(supabaseTargetMode);

  return invokeStaffProvisionWithInvoker(
    (functionName, invokeOptions) =>
      supabase.functions.invoke(functionName, invokeOptions) as Promise<FunctionsInvokeResult>,
    payload,
    { ...options, primaryFunction }
  );
}
