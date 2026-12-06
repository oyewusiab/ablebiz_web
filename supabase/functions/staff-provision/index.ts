import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonHeaders = {
  ...corsHeaders,
  "Content-Type": "application/json",
  "Cache-Control": "no-store, max-age=0",
  "Pragma": "no-cache",
};

const VALID_STAFF_ROLES = new Set([
  "super_admin",
  "admin",
  "operations_manager",
  "registration_officer",
  "accounts_officer",
  "client_service_officer",
  "marketing_officer",
  "viewer",
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RequestPayload {
  action: "create_staff" | "reconcile_staff" | "approve_request" | "diagnostic" | "complete_password_change";
  email?: string;
  fullName?: string;
  role?: string;
  department?: string;
  phone?: string | null;
  requestId?: string;
  targetProfileId?: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

/**
 * Generate a cryptographically secure, high-entropy unique temporary password (14 characters).
 * Contains uppercase, lowercase, numbers, and symbols.
 * Never uses predictable or shared values like "Welcome1".
 */
function generateSecureTempPassword(): string {
  const lowercase = "abcdefghjkmnpqrstuvwxyz";
  const uppercase = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const numbers = "23456789";
  const symbols = "!@#$%&*";
  const allChars = lowercase + uppercase + numbers + symbols;

  const array = new Uint8Array(14);
  crypto.getRandomValues(array);

  const chars = [
    lowercase[array[0] % lowercase.length],
    uppercase[array[1] % uppercase.length],
    numbers[array[2] % numbers.length],
    symbols[array[3] % symbols.length],
  ];
  for (let i = 4; i < 14; i++) {
    chars.push(allChars[array[i] % allChars.length]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = array[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/**
 * Paginated lookup of a Supabase Auth user by normalized email.
 * Avoids the 50-user default page limit of auth.admin.listUsers().
 */
async function findAuthUserByEmail(
  adminClient: ReturnType<typeof createClient>,
  normalizedEmail: string
) {
  const perPage = 200;
  for (let page = 1; page <= 25; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Failed to inspect Supabase Auth users directory: ${error.message}`);
    }
    const users = data?.users || [];
    const match = users.find(
      (u) => u.email?.trim().toLowerCase() === normalizedEmail
    );
    if (match) return match;
    if (users.length < perPage) break;
  }
  return null;
}

serve(async (req: Request) => {
  // 1. Handle CORS Preflight & Enforce POST Method
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed: Only POST requests are supported." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseServiceRoleKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("SERVICE_ROLE_KEY") ||
      Deno.env.get("SUPABASE_SERVICE_KEY");

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      throw new Error("Server configuration error: Missing required Supabase runtime environment variables.");
    }

    // 2. Strict Bearer Token Extraction & Live Validation via Supabase Auth getUser(jwt)
    // Executes BEFORE any service-role client initialization or database access.
    const authHeader = req.headers.get("Authorization")?.trim() || "";
    const bearerMatch = /^Bearer\s+(\S+)$/i.exec(authHeader);
    if (!bearerMatch) {
      return jsonResponse({ error: "Unauthorized: Missing or malformed Bearer Authorization header." }, 401);
    }

    const callerJwt = bearerMatch[1];
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${callerJwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user: callerUser }, error: callerAuthErr } = await callerClient.auth.getUser(callerJwt);
    if (callerAuthErr || !callerUser) {
      return jsonResponse(
        { error: `Unauthorized caller session: ${callerAuthErr?.message || "Invalid or expired token"}` },
        401
      );
    }

    // 3. Verify Caller has an Active, Provisioned Staff Profile via verified auth_uid
    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: callerProfile, error: callerProfErr } = await adminClient
      .from("staff_profiles")
      .select("id, full_name, email, role, is_active, auth_status")
      .eq("auth_uid", callerUser.id)
      .maybeSingle();

    if (callerProfErr || !callerProfile) {
      return jsonResponse({ error: "Access Denied: Caller staff profile not found." }, 403);
    }

    // Helper: Audit Logging (records both successful and failed operations; never logs passwords or tokens)
    const logAudit = async (
      actionName: string,
      entityId: string | null,
      oldVals: Record<string, unknown> | null,
      newVals: Record<string, unknown> | null,
      title: string
    ) => {
      try {
        const validEntityUuid = entityId && UUID_REGEX.test(entityId) ? entityId : null;
        const ops: Promise<unknown>[] = [
          adminClient.from("audit_logs").insert({
            staff_id: callerProfile.id,
            staff_email: callerProfile.email,
            action: actionName,
            entity_type: "staff_profile",
            entity_id: validEntityUuid,
            old_values: oldVals,
            new_values: newVals,
          }),
        ];

        if (validEntityUuid) {
          ops.push(
            adminClient.from("activity_timeline").insert({
              entity_type: "staff_profile",
              entity_id: validEntityUuid,
              actor_type: "staff",
              actor_id: callerProfile.id,
              event_type: actionName,
              event_title: title,
              metadata: newVals || {},
            })
          );
        }

        await Promise.all(ops);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "unknown audit error";
        console.warn("[EdgeFunction AuditLog] Warning:", msg);
      }
    };

    if (!callerProfile.is_active) {
      await logAudit(
        "staff_provision_denied_inactive",
        callerProfile.id,
        null,
        { caller_role: callerProfile.role, reason: "inactive_staff_account" },
        `Inactive staff account ${callerProfile.email} attempted staff-provision call`
      );
      return jsonResponse({ error: "Forbidden: Inactive staff account is not authorized." }, 403);
    }

    if (callerProfile.auth_status === "not_provisioned") {
      await logAudit(
        "staff_provision_denied_unprovisioned",
        callerProfile.id,
        null,
        { caller_role: callerProfile.role, reason: "not_provisioned_account" },
        `Unprovisioned staff account ${callerProfile.email} attempted staff-provision call`
      );
      return jsonResponse({ error: "Forbidden: Staff account is not provisioned." }, 403);
    }

    // 4. Parse Request Body
    let body: RequestPayload;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Payload must be a JSON object");
      }
      body = parsed as RequestPayload;
    } catch {
      return jsonResponse(
        {
          error: "Invalid JSON in request body. The request body must be a valid JSON object, e.g. {\"action\": \"diagnostic\"}",
        },
        400
      );
    }

    const { action } = body;

    // Action: Complete Password Change (Available to any active, provisioned authenticated staff member for self only)
    if (action === "complete_password_change") {
      const { data: updatedProfile, error: updErr } = await adminClient
        .from("staff_profiles")
        .update({
          must_change_password: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", callerProfile.id)
        .select()
        .single();

      if (updErr) {
        await logAudit(
          "staff_password_change_flag_failed",
          callerProfile.id,
          null,
          { error: updErr.message },
          `Failed clearing must_change_password flag for ${callerProfile.email}`
        );
        throw new Error(`Failed to update password change flag: ${updErr.message}`);
      }

      await logAudit(
        "staff_first_login_password_changed",
        callerProfile.id,
        { must_change_password: true },
        { must_change_password: false },
        `First-login permanent password established for ${callerProfile.full_name} (${callerProfile.email})`
      );

      return jsonResponse({
        success: true,
        action: "complete_password_change",
        staff: updatedProfile,
      });
    }

    // 5. All Other Actions Require Active super_admin
    const isSuperAdmin =
      callerProfile.is_active === true && callerProfile.role === "super_admin";

    if (!isSuperAdmin) {
      await logAudit(
        "staff_provision_unauthorized_attempt",
        callerProfile.id,
        null,
        { attempted_action: action || "unknown", caller_role: callerProfile.role },
        `Unauthorized staff-provision attempt (${action || "unknown"}) blocked for ${callerProfile.email} (${callerProfile.role})`
      );
      return jsonResponse(
        { error: "Forbidden: Only active super_admin staff can provision staff accounts." },
        403
      );
    }

    // =========================================================================
    // ACTION: DIAGNOSTIC (SAFE TEST MODE - ZERO MUTATIONS)
    // =========================================================================
    if (action === "diagnostic") {
      return jsonResponse({
        success: true,
        action: "diagnostic",
        authenticated: true,
        callerUserId: callerUser.id,
        callerStaffProfileFound: true,
        callerRole: callerProfile.role,
        callerActive: callerProfile.is_active,
        adminAuthClientAvailable: Boolean(adminClient && adminClient.auth && adminClient.auth.admin),
        functionVersion: "2026-12-06-v1.3-hardened",
      });
    }

    // =========================================================================
    // ACTION A: RECONCILE EXISTING ORPHANED STAFF PROFILE
    // =========================================================================
    if (action === "reconcile_staff") {
      const targetProfileId = body.targetProfileId?.trim();
      const targetEmail = body.email?.trim().toLowerCase();

      let targetQuery = adminClient.from("staff_profiles").select("*");
      if (targetProfileId) {
        if (!UUID_REGEX.test(targetProfileId)) {
          return jsonResponse({ error: "Invalid targetProfileId format." }, 400);
        }
        targetQuery = targetQuery.eq("id", targetProfileId);
      } else if (targetEmail) {
        if (!EMAIL_REGEX.test(targetEmail)) {
          return jsonResponse({ error: "Invalid email format for reconciliation." }, 400);
        }
        targetQuery = targetQuery.ilike("email", targetEmail);
      } else {
        return jsonResponse({ error: "targetProfileId or email is required for reconciliation." }, 400);
      }

      const { data: targetProfile, error: targetErr } = await targetQuery.single();
      if (targetErr || !targetProfile) {
        await logAudit(
          "staff_reconcile_failed",
          targetProfileId || null,
          null,
          { targetEmail: targetEmail || null, reason: "target_profile_not_found" },
          `Staff reconciliation failed: target profile not found`
        );
        return jsonResponse({ error: "Target staff profile not found for reconciliation." }, 404);
      }

      const normalizedTargetEmail = targetProfile.email.trim().toLowerCase();
      const existingAuthUser = await findAuthUserByEmail(adminClient, normalizedTargetEmail);

      if (existingAuthUser) {
        // CASE A: Target staff_profiles.auth_uid already matches this existing Auth user's ID
        if (targetProfile.auth_uid === existingAuthUser.id) {
          const { data: updatedProfile, error: syncErr } = await adminClient
            .from("staff_profiles")
            .update({
              auth_status: "provisioned",
              updated_at: new Date().toISOString(),
            })
            .eq("id", targetProfile.id)
            .select()
            .single();

          if (syncErr) {
            await logAudit(
              "staff_reconcile_failed",
              targetProfile.id,
              { auth_status: targetProfile.auth_status },
              { error: syncErr.message },
              `Staff reconciliation status sync failed for ${targetProfile.email}`
            );
            throw new Error(`Database error confirming linked status: ${syncErr.message}`);
          }

          await logAudit(
            "staff_auth_reconciled",
            targetProfile.id,
            { auth_status: targetProfile.auth_status },
            { auth_uid: existingAuthUser.id, auth_status: "provisioned", credentials_preserved: true },
            `Confirmed existing Auth linkage and normalized auth_status to provisioned for ${targetProfile.full_name} (${targetProfile.email})`
          );

          return jsonResponse({
            success: true,
            action: "reconcile_staff",
            message: "Staff profile is already legitimately linked to existing Supabase Auth account. Credentials preserved.",
            staff: updatedProfile,
          });
        }

        // CASE B: An Auth account exists, but target staff_profiles.auth_uid does not match it
        // DO NOT silently take ownership or reset password!
        await logAudit(
          "staff_reconcile_conflict",
          targetProfile.id,
          { auth_uid: targetProfile.auth_uid, auth_status: targetProfile.auth_status },
          { existingAuthUserId: existingAuthUser.id, reason: "auth_uid_mismatch" },
          `Reconciliation conflict blocked for ${targetProfile.email}`
        );

        return jsonResponse(
          {
            error: `Reconciliation Conflict: A Supabase Auth identity for '${targetProfile.email}' already exists (Auth ID: ${existingAuthUser.id}), but staff_profiles has auth_uid '${targetProfile.auth_uid || "null"}'. Automatic credential override is blocked to prevent unauthorized account takeover. Explicit Super Admin resolution required.`,
            conflictDetails: {
              email: targetProfile.email,
              existingAuthUserId: existingAuthUser.id,
              currentStaffProfileAuthUid: targetProfile.auth_uid,
            },
          },
          409
        );
      }

      // CASE C: No Auth user exists for this email -> Safe to provision a new Auth identity
      const tempPassword = generateSecureTempPassword();
      const { data: newAuthData, error: createAuthErr } = await adminClient.auth.admin.createUser({
        email: normalizedTargetEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: targetProfile.full_name },
      });

      if (createAuthErr || !newAuthData?.user) {
        await logAudit(
          "staff_reconcile_failed",
          targetProfile.id,
          { auth_status: targetProfile.auth_status },
          { error: createAuthErr?.message || "Unknown Auth creation error" },
          `Staff reconciliation Auth creation failed for ${targetProfile.email}`
        );
        throw new Error(`Failed to create Auth user: ${createAuthErr?.message || "Unknown error"}`);
      }

      const realAuthUid = newAuthData.user.id;

      // Link staff_profiles with the newly created Auth user ID
      const { data: updatedProfile, error: updateProfErr } = await adminClient
        .from("staff_profiles")
        .update({
          auth_uid: realAuthUid,
          auth_status: "provisioned",
          must_change_password: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetProfile.id)
        .select()
        .single();

      if (updateProfErr) {
        // Rollback created Auth user if profile update fails
        await adminClient.auth.admin.deleteUser(realAuthUid);
        await logAudit(
          "staff_reconcile_failed",
          targetProfile.id,
          { auth_status: targetProfile.auth_status },
          { error: updateProfErr.message, auth_rolled_back: true },
          `Staff reconciliation DB update failed and Auth user rolled back for ${targetProfile.email}`
        );
        throw new Error(`Database error updating staff profile with auth_uid: ${updateProfErr.message}`);
      }

      await logAudit(
        "staff_auth_provisioned",
        targetProfile.id,
        { auth_uid: targetProfile.auth_uid, auth_status: targetProfile.auth_status },
        { auth_uid: realAuthUid, auth_status: "provisioned", must_change_password: true, reconciled: true },
        `Staff account reconciled and Auth identity provisioned for ${targetProfile.full_name} (${targetProfile.email})`
      );

      return jsonResponse({
        success: true,
        action: "reconcile_staff",
        staff: updatedProfile,
        tempPassword,
      });
    }

    // =========================================================================
    // ACTION B: CREATE STAFF DIRECTLY (SUPER ADMIN)
    // =========================================================================
    if (action === "create_staff") {
      const email = body.email?.trim().toLowerCase();
      const fullName = body.fullName?.trim();
      const role = (body.role || "viewer").trim();
      const department = body.department?.trim() || "Operations";
      const phone = body.phone?.trim() || null;

      if (!email || !fullName) {
        await logAudit(
          "staff_provision_failed",
          null,
          null,
          { action: "create_staff", reason: "missing_required_fields" },
          "Staff creation rejected: missing required email or full name"
        );
        return jsonResponse({ error: "Email and Full Name are required." }, 400);
      }

      if (!EMAIL_REGEX.test(email) || email.length > 254) {
        await logAudit(
          "staff_provision_failed",
          null,
          null,
          { action: "create_staff", email, reason: "invalid_email_format" },
          `Staff creation rejected: invalid email format (${email})`
        );
        return jsonResponse({ error: "Invalid email address format." }, 400);
      }

      if (fullName.length > 150) {
        return jsonResponse({ error: "Full Name exceeds maximum length of 150 characters." }, 400);
      }

      if (!VALID_STAFF_ROLES.has(role)) {
        await logAudit(
          "staff_provision_failed",
          null,
          null,
          { action: "create_staff", email, role, reason: "invalid_role" },
          `Staff creation rejected: unsupported role '${role}'`
        );
        return jsonResponse({ error: `Invalid staff role: '${role}'.` }, 400);
      }

      // Case-insensitive check for duplicate profile
      const { data: existingProfile } = await adminClient
        .from("staff_profiles")
        .select("id")
        .ilike("email", email)
        .maybeSingle();

      if (existingProfile) {
        await logAudit(
          "staff_provision_failed",
          existingProfile.id,
          null,
          { action: "create_staff", email, reason: "duplicate_staff_profile" },
          `Duplicate staff provisioning blocked for existing email ${email}`
        );
        return jsonResponse({ error: `A staff profile with email ${email} already exists.` }, 400);
      }

      const tempPassword = generateSecureTempPassword();

      // Create identity in Supabase Auth via Auth Admin API
      const { data: authData, error: authErr } = await adminClient.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });

      if (authErr || !authData?.user) {
        await logAudit(
          "staff_provision_failed",
          null,
          null,
          { action: "create_staff", email, role, reason: "auth_admin_create_failed", error: authErr?.message || "Unknown" },
          `Staff Auth creation failed for ${email}`
        );
        return jsonResponse({ error: `Auth Admin creation failed: ${authErr?.message || "Unknown error"}` }, 400);
      }

      const realAuthUid = authData.user.id;

      // Insert into staff_profiles with authoritative auth_uid
      const { data: createdStaff, error: insertErr } = await adminClient
        .from("staff_profiles")
        .insert({
          auth_uid: realAuthUid,
          email,
          full_name: fullName,
          role,
          department,
          phone,
          is_active: true,
          auth_status: "provisioned",
          must_change_password: true,
        })
        .select()
        .single();

      if (insertErr) {
        // Rollback Auth user if profile insert fails to avoid dangling identities
        await adminClient.auth.admin.deleteUser(realAuthUid);
        await logAudit(
          "staff_provision_failed",
          null,
          null,
          { action: "create_staff", email, role, reason: "profile_insert_failed", error: insertErr.message, auth_rolled_back: true },
          `Staff profile insert failed and Auth user rolled back for ${email}`
        );
        throw new Error(`Failed to create staff profile: ${insertErr.message}`);
      }

      await logAudit(
        "staff_auth_provisioned",
        createdStaff.id,
        null,
        { email, role, department, auth_uid: realAuthUid, auth_status: "provisioned", must_change_password: true },
        `Staff account directly provisioned: ${fullName} (${email}) with role ${role}`
      );

      return jsonResponse({
        success: true,
        action: "create_staff",
        staff: createdStaff,
        tempPassword,
      });
    }

    // =========================================================================
    // ACTION C: APPROVE ADMIN CHANGE REQUEST (SUPER ADMIN APPROVAL)
    // =========================================================================
    if (action === "approve_request") {
      const requestId = body.requestId?.trim();
      if (!requestId || !UUID_REGEX.test(requestId)) {
        return jsonResponse({ error: "A valid requestId UUID is required." }, 400);
      }

      const { data: reqRecord, error: reqErr } = await adminClient
        .from("staff_change_requests")
        .select("*")
        .eq("id", requestId)
        .single();

      if (reqErr || !reqRecord) {
        return jsonResponse({ error: "Staff change request not found." }, 404);
      }

      if (reqRecord.status !== "pending") {
        return jsonResponse(
          { error: `Request cannot be approved: current status is ${reqRecord.status}` },
          400
        );
      }

      if (reqRecord.request_type !== "create_staff") {
        return jsonResponse(
          { error: "Edge Function provisioning only executes create_staff requests." },
          400
        );
      }

      const changes = reqRecord.requested_changes || {};
      const targetEmail = (changes.email || "").trim().toLowerCase();
      const targetFullName = (changes.full_name || "").trim();
      const targetRole = (reqRecord.requested_role || "viewer").trim();
      const targetDept = (changes.department || "").trim() || "Operations";
      const targetPhone = (changes.phone || "").trim() || null;

      if (!targetEmail || !targetFullName || !EMAIL_REGEX.test(targetEmail)) {
        await logAudit(
          "staff_provision_approval_failed",
          reqRecord.id,
          { status: "pending" },
          { request_id: reqRecord.id, reason: "invalid_request_payload" },
          `Staff change request #${reqRecord.id.slice(0, 8)} failed validation`
        );
        return jsonResponse(
          { error: "Missing or invalid requested email or full name in change request payload." },
          400
        );
      }

      if (!VALID_STAFF_ROLES.has(targetRole)) {
        return jsonResponse({ error: `Invalid requested staff role: '${targetRole}'.` }, 400);
      }

      // Prevent duplicate staff profile before creating Auth user
      const { data: existingProfile } = await adminClient
        .from("staff_profiles")
        .select("id")
        .ilike("email", targetEmail)
        .maybeSingle();

      if (existingProfile) {
        const dupMsg = `A staff profile with email ${targetEmail} already exists.`;
        await adminClient
          .from("staff_change_requests")
          .update({
            status: "failed",
            execution_error: dupMsg,
            reviewed_by: callerProfile.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", reqRecord.id);

        await logAudit(
          "staff_provision_approval_failed",
          existingProfile.id,
          { request_id: reqRecord.id, status: "pending" },
          { request_id: reqRecord.id, email: targetEmail, status: "failed", reason: "duplicate_staff_profile" },
          `Staff change request #${reqRecord.id.slice(0, 8)} failed: duplicate email ${targetEmail}`
        );

        return jsonResponse({ error: dupMsg }, 400);
      }

      const tempPassword = generateSecureTempPassword();

      // Create identity in Supabase Auth
      const { data: authData, error: authErr } = await adminClient.auth.admin.createUser({
        email: targetEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: targetFullName },
      });

      if (authErr || !authData?.user) {
        const errMsg = authErr?.message || "Unknown Auth Admin error";
        await adminClient
          .from("staff_change_requests")
          .update({
            status: "failed",
            execution_error: errMsg,
            reviewed_by: callerProfile.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", reqRecord.id);

        await logAudit(
          "staff_provision_approval_failed",
          reqRecord.id,
          { request_id: reqRecord.id, status: "pending" },
          { request_id: reqRecord.id, email: targetEmail, status: "failed", error: errMsg },
          `Staff change request #${reqRecord.id.slice(0, 8)} failed during Auth creation`
        );

        return jsonResponse({ error: `Auth Admin creation failed: ${errMsg}` }, 400);
      }

      const realAuthUid = authData.user.id;

      // Insert into staff_profiles
      const { data: createdStaff, error: insertErr } = await adminClient
        .from("staff_profiles")
        .insert({
          auth_uid: realAuthUid,
          email: targetEmail,
          full_name: targetFullName,
          role: targetRole,
          department: targetDept,
          phone: targetPhone,
          is_active: true,
          auth_status: "provisioned",
          must_change_password: true,
        })
        .select()
        .single();

      if (insertErr) {
        await adminClient.auth.admin.deleteUser(realAuthUid);
        await adminClient
          .from("staff_change_requests")
          .update({
            status: "failed",
            execution_error: insertErr.message,
            reviewed_by: callerProfile.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", reqRecord.id);

        await logAudit(
          "staff_provision_approval_failed",
          reqRecord.id,
          { request_id: reqRecord.id, status: "pending" },
          { request_id: reqRecord.id, email: targetEmail, status: "failed", error: insertErr.message, auth_rolled_back: true },
          `Staff change request #${reqRecord.id.slice(0, 8)} failed during profile creation`
        );

        throw new Error(`Failed to create staff profile: ${insertErr.message}`);
      }

      // Mark request executed
      await adminClient
        .from("staff_change_requests")
        .update({
          status: "executed",
          reviewed_by: callerProfile.id,
          reviewed_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          target_staff_profile_id: createdStaff.id,
        })
        .eq("id", reqRecord.id);

      await logAudit(
        "staff_auth_provision_approved",
        createdStaff.id,
        { request_id: reqRecord.id, status: "pending" },
        { auth_uid: realAuthUid, auth_status: "provisioned", status: "executed", must_change_password: true },
        `Staff creation request #${reqRecord.id.slice(0, 8)} approved and provisioned for ${targetFullName}`
      );

      return jsonResponse({
        success: true,
        action: "approve_request",
        staff: createdStaff,
        tempPassword,
      });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err: unknown) {
    const safeMsg = err instanceof Error ? err.message : "Internal server error during provisioning";
    console.error("[EdgeFunction Error]:", safeMsg);
    return jsonResponse({ error: safeMsg }, 500);
  }
});
