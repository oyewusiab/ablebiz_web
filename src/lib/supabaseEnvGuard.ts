export const PRODUCTION_SUPABASE_PROJECT_REF = "ksjphkqxudtkduuhnyvn";
export const STAGING_SUPABASE_PROJECT_REF = "lrbegezsemnxzovjpykg";

const PRODUCTION_HOSTNAMES = new Set([
  "ablebiz.com.ng",
  "www.ablebiz.com.ng",
  "suite.ablebiz.com.ng",
]);

export type SupabaseTargetMode = "production" | "staging" | "blocked";
export type SupabaseClientKeyFormat = "sb_publishable" | "jwt_anon" | "unknown";

export interface SupabaseEnvGuardInput {
  deployEnv?: string;
  hostname?: string;
  configuredUrl?: string;
  configuredAnonKey?: string;
  allowProdFallback?: boolean;
  prodFallbackUrl?: string;
  prodFallbackAnonKey?: string;
}

export interface ResolvedSupabaseConfig {
  enabled: boolean;
  mode: SupabaseTargetMode;
  url: string | null;
  anonKey: string | null;
  projectRef: string | null;
  keyFormat: SupabaseClientKeyFormat | null;
  error: string | null;
}

function extractProjectRefFromUrl(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "https:") return null;
    const match = parsed.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function parseJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const decoded =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(decoded);
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function inspectClientKey(token: string): {
  format: SupabaseClientKeyFormat;
  isPrivilegedSecret: boolean;
  jwtRef: string | null;
  jwtRole: string | null;
} {
  const trimmed = token.trim();
  if (/^sb_secret_/i.test(trimmed)) {
    return { format: "unknown", isPrivilegedSecret: true, jwtRef: null, jwtRole: "service_role" };
  }
  if (/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(trimmed)) {
    return { format: "sb_publishable", isPrivilegedSecret: false, jwtRef: null, jwtRole: null };
  }
  const payload = parseJwtPayload(trimmed);
  if (payload) {
    const jwtRef = typeof payload.ref === "string" ? payload.ref.toLowerCase() : null;
    const jwtRole = typeof payload.role === "string" ? payload.role.toLowerCase() : null;
    const isPrivilegedSecret = jwtRole === "service_role" || jwtRole === "supabase_admin";
    return {
      format: isPrivilegedSecret ? "unknown" : "jwt_anon",
      isPrivilegedSecret,
      jwtRef,
      jwtRole,
    };
  }
  return { format: "unknown", isPrivilegedSecret: false, jwtRef: null, jwtRole: null };
}

/**
 * Fail-closed Supabase environment isolation guard.
 *
 * Guarantees:
 * - Supports both Supabase `sb_publishable_...` keys and legacy JWT `anon` keys.
 * - Rejects privileged server keys (`sb_secret_...` or JWT `service_role`) in client bundles.
 * - Vercel Preview, staging, and local non-production builds NEVER silently fall back
 *   to Production Supabase (ksjphkqxudtkduuhnyvn).
 * - Non-production builds refuse initialization if VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY
 *   is missing, malformed, unrecognized, or references Production (via URL or JWT ref).
 * - Production builds preserve existing Production hosting compatibility.
 */
export function resolveSupabaseConfig(input: SupabaseEnvGuardInput): ResolvedSupabaseConfig {
  const deployEnv = (input.deployEnv || "development").trim().toLowerCase();
  const hostname = (input.hostname || "").trim().toLowerCase();
  const configuredUrl = (input.configuredUrl || "").trim();
  const configuredAnonKey = (input.configuredAnonKey || "").trim();

  const isExplicitProduction = deployEnv === "production";
  const isProductionHost = Boolean(hostname) && PRODUCTION_HOSTNAMES.has(hostname);
  const isPreviewHost = Boolean(hostname) && /\.vercel\.app$/i.test(hostname);
  const isProductionTarget = isExplicitProduction || isProductionHost;
  const isNonProduction = !isProductionTarget || (isPreviewHost && !isExplicitProduction);

  if (isNonProduction) {
    if (!configuredUrl || !configuredAnonKey) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): Preview/Staging requires explicit VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY configured for an isolated staging project.",
      };
    }

    const urlRef = extractProjectRefFromUrl(configuredUrl);
    if (!urlRef) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): VITE_SUPABASE_URL must be a valid https://<project-ref>.supabase.co URL.",
      };
    }

    const keyInfo = inspectClientKey(configuredAnonKey);
    if (keyInfo.isPrivilegedSecret) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): Privileged secret/service_role keys are prohibited in frontend VITE_SUPABASE_ANON_KEY.",
      };
    }

    if (keyInfo.format === "unknown") {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): VITE_SUPABASE_ANON_KEY must be a valid Supabase sb_publishable_ key or anon JWT.",
      };
    }

    if (
      urlRef === PRODUCTION_SUPABASE_PROJECT_REF ||
      configuredUrl.toLowerCase().includes(PRODUCTION_SUPABASE_PROJECT_REF) ||
      keyInfo.jwtRef === PRODUCTION_SUPABASE_PROJECT_REF
    ) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): Preview/Staging environments are prohibited from connecting to Production Supabase.",
      };
    }

    if (keyInfo.jwtRef && keyInfo.jwtRef !== urlRef) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        keyFormat: null,
        error:
          "Supabase initialization blocked (fail-closed): VITE_SUPABASE_ANON_KEY project reference does not match VITE_SUPABASE_URL.",
      };
    }

    return {
      enabled: true,
      mode: "staging",
      url: configuredUrl,
      anonKey: configuredAnonKey,
      projectRef: urlRef,
      keyFormat: keyInfo.format,
      error: null,
    };
  }

  // Production environment: enforce strict Production-only Supabase target (fail-closed against Staging mis-scoping)
  const prodUrl = configuredUrl || (input.allowProdFallback ? (input.prodFallbackUrl || "").trim() : "");
  const prodKey = configuredAnonKey || (input.allowProdFallback ? (input.prodFallbackAnonKey || "").trim() : "");

  const prodRef = prodUrl ? extractProjectRefFromUrl(prodUrl) : null;
  const prodKeyInfo = prodKey ? inspectClientKey(prodKey) : null;
  if (
    !prodUrl ||
    !prodKey ||
    !prodRef ||
    !prodKeyInfo ||
    prodKeyInfo.isPrivilegedSecret ||
    prodKeyInfo.format === "unknown"
  ) {
    return {
      enabled: false,
      mode: "blocked",
      url: null,
      anonKey: null,
      projectRef: null,
      keyFormat: null,
      error: "Supabase initialization blocked: Missing or invalid Production Supabase configuration.",
    };
  }

  if (
    prodRef === STAGING_SUPABASE_PROJECT_REF ||
    prodRef !== PRODUCTION_SUPABASE_PROJECT_REF ||
    (prodKeyInfo.jwtRef && prodKeyInfo.jwtRef !== PRODUCTION_SUPABASE_PROJECT_REF)
  ) {
    return {
      enabled: false,
      mode: "blocked",
      url: null,
      anonKey: null,
      projectRef: null,
      keyFormat: null,
      error:
        "Supabase initialization blocked (fail-closed): Production environment is prohibited from connecting to Staging or non-production Supabase projects.",
    };
  }

  return {
    enabled: true,
    mode: "production",
    url: prodUrl,
    anonKey: prodKey,
    projectRef: prodRef,
    keyFormat: prodKeyInfo.format,
    error: null,
  };
}
