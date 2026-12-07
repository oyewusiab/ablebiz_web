import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { resolveSupabaseConfig, type SupabaseTargetMode } from "./supabaseEnvGuard";

declare const __ABLEBIZ_DEPLOY_ENV__: string | undefined;
declare const __ABLEBIZ_ALLOW_PROD_FALLBACK__: boolean | undefined;
declare const __ABLEBIZ_SUPABASE_URL__: string | undefined;
declare const __ABLEBIZ_SUPABASE_ANON_KEY__: string | undefined;

// Production fallback is compile-time gated to Production builds ONLY (dead-code eliminated from Preview/Staging bundles).
const PROD_FALLBACK_URL =
  typeof __ABLEBIZ_ALLOW_PROD_FALLBACK__ !== "undefined" && __ABLEBIZ_ALLOW_PROD_FALLBACK__ === true
    ? "https://ksjphkqxudtkduuhnyvn.supabase.co"
    : "";
const PROD_FALLBACK_ANON_KEY =
  typeof __ABLEBIZ_ALLOW_PROD_FALLBACK__ !== "undefined" && __ABLEBIZ_ALLOW_PROD_FALLBACK__ === true
    ? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtzanBoa3F4dWR0a2R1dWhueXZuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYzMzM2ODYsImV4cCI6MjA5MTkwOTY4Nn0.iKSSYA2t4nE4HJdIvFNraAsykwweWx29K57L1yNTSvU"
    : "";

const DEPLOY_ENV =
  typeof __ABLEBIZ_DEPLOY_ENV__ !== "undefined"
    ? __ABLEBIZ_DEPLOY_ENV__
    : (import.meta.env?.VITE_DEPLOY_ENV as string | undefined) || "development";

const ALLOW_PROD_FALLBACK =
  typeof __ABLEBIZ_ALLOW_PROD_FALLBACK__ !== "undefined" && __ABLEBIZ_ALLOW_PROD_FALLBACK__ === true;

const CONFIGURED_URL =
  typeof __ABLEBIZ_SUPABASE_URL__ !== "undefined"
    ? __ABLEBIZ_SUPABASE_URL__
    : (import.meta.env?.VITE_SUPABASE_URL as string | undefined);

const CONFIGURED_ANON_KEY =
  typeof __ABLEBIZ_SUPABASE_ANON_KEY__ !== "undefined"
    ? __ABLEBIZ_SUPABASE_ANON_KEY__
    : (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined);

const resolved = resolveSupabaseConfig({
  deployEnv: DEPLOY_ENV,
  hostname: typeof window !== "undefined" ? window.location.hostname : "",
  configuredUrl: CONFIGURED_URL,
  configuredAnonKey: CONFIGURED_ANON_KEY,
  allowProdFallback: ALLOW_PROD_FALLBACK,
  prodFallbackUrl: PROD_FALLBACK_URL,
  prodFallbackAnonKey: PROD_FALLBACK_ANON_KEY,
});

function createBlockedSupabaseClient(reason: string): SupabaseClient {
  const errResult = () => Promise.resolve({ data: null, error: new Error(reason) });

  const createQueryBuilder = () => {
    const builder: Record<string, unknown> = {};
    const proxy: unknown = new Proxy(builder, {
      get(_target, prop) {
        if (prop === "then") {
          return (resolve: (val: unknown) => void) => resolve({ data: null, error: new Error(reason), count: null });
        }
        return () => proxy;
      },
    });
    return proxy;
  };

  const blockedAuth = {
    getSession: () => Promise.resolve({ data: { session: null }, error: new Error(reason) }),
    getUser: () => Promise.resolve({ data: { user: null }, error: new Error(reason) }),
    signInWithPassword: errResult,
    signOut: () => Promise.resolve({ error: null }),
    resetPasswordForEmail: errResult,
    updateUser: errResult,
    onAuthStateChange: () => ({
      data: { subscription: { unsubscribe: () => {} } },
    }),
  };

  const blockedClient = {
    auth: blockedAuth,
    from: () => createQueryBuilder(),
    rpc: errResult,
    functions: {
      invoke: errResult,
    },
    storage: {
      from: () => ({
        upload: errResult,
        download: errResult,
        remove: errResult,
        list: errResult,
        createSignedUrl: errResult,
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
      }),
    },
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
      subscribe: () => ({}),
      unsubscribe: () => Promise.resolve("ok"),
    }),
    removeChannel: () => Promise.resolve("ok"),
  };

  return blockedClient as unknown as SupabaseClient;
}

if (!resolved.enabled && typeof window !== "undefined" && resolved.error) {
  console.warn(`[ABLEBIZ Env Guard] ${resolved.error}`);
}

export const supabaseEnabled: boolean = resolved.enabled;
export const supabaseConfigError: string | null = resolved.error;
export const supabaseTargetMode: SupabaseTargetMode = resolved.mode;
export const supabaseProjectRef: string | null = resolved.projectRef;

export const supabase: SupabaseClient =
  resolved.enabled && resolved.url && resolved.anonKey
    ? createClient(resolved.url, resolved.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : createBlockedSupabaseClient(
        resolved.error || "Supabase client is disabled by environment isolation guard."
      );
