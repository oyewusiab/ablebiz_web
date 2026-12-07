import test from "node:test";
import assert from "node:assert/strict";
import {
  extractFunctionsHttpStatus,
  shouldFallbackToStaffProvision,
  invokeStaffProvisionWithInvoker,
  resolvePrimaryProvisionFunction,
  resolveSuiteLoginUrl,
  normalizeStaffAuthStatus,
  isStaffAuthProvisioned,
  type FunctionsInvokeResult,
  type FunctionsInvoker,
  type ProvisionStaffPayload,
} from "../staffProvisioning";

function makeHttpErrorResult(
  status: number,
  body: Record<string, unknown>,
  options?: { omitResponseField?: boolean }
): FunctionsInvokeResult {
  const response = new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
  return {
    data: null,
    error: {
      name: "FunctionsHttpError",
      // Mirrors exact @supabase/functions-js FunctionsHttpError.message (does NOT include "404" or "not found")
      message: "Edge Function returned a non-2xx status code",
      context: response,
    },
    response: options?.omitResponseField ? undefined : response,
  };
}

test("404 from super-api falls back to staff-provision and preserves auth headers and payload", async () => {
  const calls: Array<{ name: string; body: ProvisionStaffPayload; headers?: Record<string, string> }> = [];
  const payload: ProvisionStaffPayload = {
    action: "create_staff",
    email: "new.staff@ablebiz-staging.test",
    fullName: "Staging Staff",
    role: "registration_officer",
    department: "Operations",
    phone: "+2348000000001",
  };
  const authHeaders = {
    Authorization: "Bearer es256-super-admin-token",
    "x-custom-trace": "trace-404-fallback",
  };

  const mockInvoker: FunctionsInvoker = async (functionName, options) => {
    calls.push({ name: functionName, body: options.body, headers: options.headers });
    if (functionName === "super-api") {
      return makeHttpErrorResult(404, { code: "NOT_FOUND", message: "Requested function was not found" });
    }
    return {
      data: {
        success: true,
        action: "create_staff",
        staff: {
          id: "staff-uuid-1",
          auth_uid: "auth-uuid-1",
          email: payload.email!,
          full_name: payload.fullName!,
          role: payload.role!,
          is_active: true,
          auth_status: "provisioned",
          must_change_password: true,
        },
        tempPassword: "Temp!Password12",
      },
      error: null,
    };
  };

  const result = await invokeStaffProvisionWithInvoker(mockInvoker, payload, { headers: authHeaders });

  assert.equal(result.success, true);
  assert.equal(result.staff?.email, payload.email);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "super-api");
  assert.equal(calls[1].name, "staff-provision");
  assert.deepEqual(calls[0].body, payload);
  assert.deepEqual(calls[1].body, payload);
  assert.deepEqual(calls[0].headers, authHeaders);
  assert.deepEqual(calls[1].headers, authHeaders);
});

test("404 detected via FunctionsHttpError.context.status even if res.response is absent", async () => {
  const res = makeHttpErrorResult(404, { error: "Not found" }, { omitResponseField: true });
  assert.equal(extractFunctionsHttpStatus(res), 404);
  assert.equal(shouldFallbackToStaffProvision(res), true);
});

for (const { status, label, serverError } of [
  { status: 401, label: "401 authentication error", serverError: "Unauthorized caller session: invalid JWT" },
  { status: 403, label: "403 authorization error", serverError: "Forbidden: Only active super_admin staff can provision staff accounts." },
  { status: 400, label: "400 validation error", serverError: "A staff profile with email dup@ablebiz-staging.test already exists." },
  { status: 500, label: "500 server-side failure", serverError: "Internal server error during provisioning" },
]) {
  test(`Does NOT fallback to staff-provision on ${label}`, async () => {
    const calls: string[] = [];
    const mockInvoker: FunctionsInvoker = async (functionName) => {
      calls.push(functionName);
      return makeHttpErrorResult(status, { error: serverError });
    };

    await assert.rejects(
      () => invokeStaffProvisionWithInvoker(mockInvoker, { action: "diagnostic" }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, serverError);
        return true;
      }
    );

    assert.deepEqual(calls, ["super-api"]);
  });
}

test("Does NOT fallback on transport/relay errors without an HTTP 404 status", async () => {
  const calls: string[] = [];
  const mockInvoker: FunctionsInvoker = async (functionName) => {
    calls.push(functionName);
    return {
      data: null,
      error: {
        name: "FunctionsFetchError",
        // Even if an unrelated error message accidentally contained "404", status is null -> NO fallback
        message: "Failed to send request (network 404 not found)",
        context: null,
      },
      response: null,
    };
  };

  assert.equal(
    shouldFallbackToStaffProvision({
      data: null,
      error: { message: "404 not found", context: null },
      response: null,
    }),
    false
  );

  await assert.rejects(() => invokeStaffProvisionWithInvoker(mockInvoker, { action: "diagnostic" }));
  assert.deepEqual(calls, ["super-api"]);
});

test("resolveSuiteLoginUrl uses environment-specific Suite URL and blocks Production redirect in Staging", () => {
  // Vercel Preview / Staging with VITE_SUITE_URL unset
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "",
      windowOrigin: "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app",
      targetMode: "staging",
    }),
    "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app/admin/login"
  );

  // Local development
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "",
      windowOrigin: "http://localhost:5173",
      targetMode: "staging",
    }),
    "http://localhost:5173/admin/login"
  );

  // Staging guard: refuses misconfigured production VITE_SUITE_URL
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "https://www.ablebiz.com.ng",
      windowOrigin: "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app",
      targetMode: "staging",
    }),
    "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app/admin/login"
  );
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "https://suite.ablebiz.com.ng/",
      windowOrigin: "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app",
      targetMode: "staging",
    }),
    "https://ablebizonline-git-feat-phase-2-8a7d41-adebayo-oyewusis-projects.vercel.app/admin/login"
  );

  // Production Stage 1 (combined)
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "",
      windowOrigin: "https://www.ablebiz.com.ng",
      targetMode: "production",
    }),
    "https://www.ablebiz.com.ng/admin/login"
  );

  // Production Stage 3-4 (split suite subdomain)
  assert.equal(
    resolveSuiteLoginUrl({
      configuredSuiteUrl: "https://suite.ablebiz.com.ng/",
      windowOrigin: "https://www.ablebiz.com.ng",
      targetMode: "production",
    }),
    "https://suite.ablebiz.com.ng/admin/login"
  );
});

test("Staff provisioning auth_status lifecycle normalization is consistent across provisioned, active, and not_provisioned", () => {
  const uid = "11111111-2222-3333-4444-555555555555";

  // Canonical newly provisioned staff
  assert.equal(normalizeStaffAuthStatus("provisioned", uid), "provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: uid, auth_status: "provisioned" }), true);

  // Legacy/existing linked staff marked 'active'
  assert.equal(normalizeStaffAuthStatus("active", uid), "provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: uid, auth_status: "active" }), true);

  // Linked staff with unset auth_status
  assert.equal(normalizeStaffAuthStatus(null, uid), "provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: uid, auth_status: null }), true);

  // Explicitly not_provisioned (even if auth_uid exists) -> denied
  assert.equal(normalizeStaffAuthStatus("not_provisioned", uid), "not_provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: uid, auth_status: "not_provisioned" }), false);

  // Orphaned staff with no auth_uid (even if status says provisioned/active) -> denied
  assert.equal(normalizeStaffAuthStatus("provisioned", null), "not_provisioned");
  assert.equal(normalizeStaffAuthStatus("active", ""), "not_provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: null, auth_status: "provisioned" }), false);

  // Unknown status -> fail-closed
  assert.equal(normalizeStaffAuthStatus("suspended_unknown", uid), "not_provisioned");
  assert.equal(isStaffAuthProvisioned({ auth_uid: uid, auth_status: "suspended_unknown" }), false);
});

test("resolvePrimaryProvisionFunction targets canonical staff-provision in staging and preserves super-api in production", async () => {
  assert.equal(resolvePrimaryProvisionFunction("staging"), "staff-provision");
  assert.equal(resolvePrimaryProvisionFunction("blocked"), "staff-provision");
  assert.equal(resolvePrimaryProvisionFunction("production"), "super-api");

  // Confirm staging primary invocation calls staff-provision directly (avoiding undeployed super-api CORS preflight failure)
  const calls: string[] = [];
  const res = await invokeStaffProvisionWithInvoker(
    async (name) => {
      calls.push(name);
      return { data: { success: true, action: "diagnostic" }, error: null };
    },
    { action: "diagnostic" },
    { primaryFunction: resolvePrimaryProvisionFunction("staging") }
  );
  assert.equal(res.success, true);
  assert.deepEqual(calls, ["staff-provision"]);
});
