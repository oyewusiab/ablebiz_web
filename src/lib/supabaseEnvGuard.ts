export const PRODUCTION_SUPABASE_PROJECT_REF = "ksjphkqxudtkduuhnyvn";

export type SupabaseTargetMode = "production" | "staging" | "blocked";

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

function extractProjectRefFromJwt(token: string): string | null {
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
    return typeof payload?.ref === "string" ? payload.ref.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Fail-closed Supabase environment isolation guard.
 *
 * Guarantees:
 * - Vercel Preview, staging, and local non-production builds NEVER silently fall back
 *   to Production Supabase (ksjphkqxudtkduuhnyvn).
 * - Non-production builds refuse initialization if VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY
 *   is missing, malformed, or references Production (via URL or JWT ref).
 * - Production builds preserve existing Production hosting compatibility.
 */
export function resolveSupabaseConfig(input: SupabaseEnvGuardInput): ResolvedSupabaseConfig {
  const deployEnv = (input.deployEnv || "development").trim().toLowerCase();
  const hostname = (input.hostname || "").trim().toLowerCase();
  const configuredUrl = (input.configuredUrl || "").trim();
  const configuredAnonKey = (input.configuredAnonKey || "").trim();

  const isExplicitProduction = deployEnv === "production";
  const isPreviewHost = Boolean(hostname) && /\.vercel\.app$/i.test(hostname);
  const isNonProduction = !isExplicitProduction || (isPreviewHost && !isExplicitProduction);

  if (isNonProduction) {
    if (!configuredUrl || !configuredAnonKey) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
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
        error:
          "Supabase initialization blocked (fail-closed): VITE_SUPABASE_URL must be a valid https://<project-ref>.supabase.co URL.",
      };
    }

    const jwtRef = extractProjectRefFromJwt(configuredAnonKey);
    if (
      urlRef === PRODUCTION_SUPABASE_PROJECT_REF ||
      configuredUrl.toLowerCase().includes(PRODUCTION_SUPABASE_PROJECT_REF) ||
      jwtRef === PRODUCTION_SUPABASE_PROJECT_REF
    ) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
        error:
          "Supabase initialization blocked (fail-closed): Preview/Staging environments are prohibited from connecting to Production Supabase.",
      };
    }

    if (jwtRef && jwtRef !== urlRef) {
      return {
        enabled: false,
        mode: "blocked",
        url: null,
        anonKey: null,
        projectRef: null,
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
      error: null,
    };
  }

  // Production environment: prefer explicit env vars, preserve existing Production fallback only in Production
  const prodUrl = configuredUrl || (input.allowProdFallback ? (input.prodFallbackUrl || "").trim() : "");
  const prodKey = configuredAnonKey || (input.allowProdFallback ? (input.prodFallbackAnonKey || "").trim() : "");

  const prodRef = prodUrl ? extractProjectRefFromUrl(prodUrl) : null;
  if (!prodUrl || !prodKey || !prodRef) {
    return {
      enabled: false,
      mode: "blocked",
      url: null,
      anonKey: null,
      projectRef: null,
      error: "Supabase initialization blocked: Missing or invalid Production Supabase configuration.",
    };
  }

  return {
    enabled: true,
    mode: "production",
    url: prodUrl,
    anonKey: prodKey,
    projectRef: prodRef,
    error: null,
  };
}
