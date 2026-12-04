import test from "node:test";
import assert from "node:assert/strict";
import {
  PRODUCTION_SUPABASE_PROJECT_REF,
  resolveSupabaseConfig,
} from "../supabaseEnvGuard";

function makeFakeJwt(ref: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: "supabase", ref, role: "anon" })).toString("base64url");
  return `${header}.${payload}.signature`;
}

test("Preview build fails closed when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are missing", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "preview",
    hostname: "ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app",
    configuredUrl: "",
    configuredAnonKey: "",
    allowProdFallback: false,
    prodFallbackUrl: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
    prodFallbackAnonKey: makeFakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
  });

  assert.equal(res.enabled, false);
  assert.equal(res.mode, "blocked");
  assert.equal(res.url, null);
  assert.match(res.error || "", /fail-closed/i);
});

test("Preview build refuses Production Supabase URL even when explicitly injected", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "preview",
    hostname: "ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app",
    configuredUrl: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
    configuredAnonKey: makeFakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
    allowProdFallback: false,
  });

  assert.equal(res.enabled, false);
  assert.equal(res.mode, "blocked");
  assert.match(res.error || "", /prohibited from connecting to Production/i);
});

test("Preview build refuses Production JWT anon key even if paired with a non-production URL", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "preview",
    hostname: "ablebizonline-git-feat-phase-2.vercel.app",
    configuredUrl: "https://isolatedstagingref12.supabase.co",
    configuredAnonKey: makeFakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
    allowProdFallback: false,
  });

  assert.equal(res.enabled, false);
  assert.equal(res.mode, "blocked");
  assert.match(res.error || "", /prohibited from connecting to Production/i);
});

test("Preview build rejects mismatched staging URL and JWT project ref", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "preview",
    configuredUrl: "https://stagingprojectalpha1.supabase.co",
    configuredAnonKey: makeFakeJwt("stagingprojectbeta22"),
    allowProdFallback: false,
  });

  assert.equal(res.enabled, false);
  assert.equal(res.mode, "blocked");
  assert.match(res.error || "", /does not match/i);
});

test("Preview build accepts valid isolated staging project with sb_publishable or matching JWT key", () => {
  const resPublishable = resolveSupabaseConfig({
    deployEnv: "preview",
    hostname: "ablebizonline-git-feat-phase-2.vercel.app",
    configuredUrl: "https://isolatedstagingref12.supabase.co",
    configuredAnonKey: "sb_publishable_example_non_prod_key_1234567890",
    allowProdFallback: false,
  });

  assert.equal(resPublishable.enabled, true);
  assert.equal(resPublishable.mode, "staging");
  assert.equal(resPublishable.projectRef, "isolatedstagingref12");
  assert.equal(resPublishable.error, null);

  const resJwt = resolveSupabaseConfig({
    deployEnv: "preview",
    hostname: "ablebizonline-git-feat-phase-2.vercel.app",
    configuredUrl: "https://isolatedstagingref12.supabase.co",
    configuredAnonKey: makeFakeJwt("isolatedstagingref12"),
    allowProdFallback: false,
  });

  assert.equal(resJwt.enabled, true);
  assert.equal(resJwt.mode, "staging");
  assert.equal(resJwt.projectRef, "isolatedstagingref12");
});

test("Preview build rejects non-HTTPS or non-Supabase URLs", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "preview",
    configuredUrl: "http://isolatedstagingref12.supabase.co",
    configuredAnonKey: "sb_publishable_example",
    allowProdFallback: false,
  });

  assert.equal(res.enabled, false);
  assert.equal(res.mode, "blocked");
});

test("Production build preserves existing Production configuration and fallback", () => {
  const res = resolveSupabaseConfig({
    deployEnv: "production",
    hostname: "www.ablebiz.com.ng",
    configuredUrl: "",
    configuredAnonKey: "",
    allowProdFallback: true,
    prodFallbackUrl: `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
    prodFallbackAnonKey: makeFakeJwt(PRODUCTION_SUPABASE_PROJECT_REF),
  });

  assert.equal(res.enabled, true);
  assert.equal(res.mode, "production");
  assert.equal(res.projectRef, PRODUCTION_SUPABASE_PROJECT_REF);
  assert.equal(res.error, null);
});
