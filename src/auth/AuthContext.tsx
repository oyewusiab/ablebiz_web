import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session, User as SupabaseAuthUser } from "@supabase/supabase-js";
import { supabase, supabaseConfigError, supabaseEnabled } from "../lib/supabaseClient";
import { isStaffAuthProvisioned } from "../lib/staffProvisioning";
import { InactivityWarningModal } from "../components/admin/InactivityWarningModal";
import {
  recordUserActivity,
  clearActivityTracker,
  getRemainingInactivitySeconds,
  isSessionExpiredByInactivity,
  subscribeToAuthBroadcast,
  broadcastAuthMessage,
  INACTIVITY_WARNING_MS,
} from "./sessionManager";

export type StaffRole =
  | "super_admin"
  | "admin"
  | "operations_manager"
  | "registration_officer"
  | "accounts_officer"
  | "client_service_officer"
  | "marketing_officer"
  | "viewer"
  // Aliases for compatibility
  | "managing_director"
  | "compliance_officer"
  | "accountant"
  | "legal_officer"
  | "receptionist_support"
  | "customer";

export interface StaffProfile {
  id: string;
  auth_uid: string;
  email: string;
  full_name: string;
  role: StaffRole;
  department: string;
  phone?: string | null;
  is_active: boolean;
  must_change_password?: boolean;
  auth_status?: string | null;
  job_title?: string | null;
  employment_type?: "full_time" | "part_time" | "contract" | "intern" | string | null;
  employment_status?: "active" | "probation" | "on_leave" | "suspended" | "deprovisioned" | string | null;
  reporting_manager_id?: string | null;
  hire_date?: string | null;
  work_location?: string | null;
  avatar_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface RolePermissionRule {
  id: string;
  role: string;
  module: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_approve: boolean;
  can_export: boolean;
}

export type PermissionAction = "view" | "create" | "edit" | "delete" | "approve" | "export";

export interface SuiteUser {
  id: string;
  authUid: string;
  name: string;
  email: string;
  role: StaffRole;
  department: string;
  phone?: string | null;
  isActive: boolean;
  avatarUrl?: string | null;
  // Legacy compatibility helpers
  permissions: {
    dashboard: boolean;
    referrals: boolean;
    clients: boolean;
    reports: boolean;
    settings: boolean;
    users: boolean;
  };
}

interface AuthContextType {
  user: SuiteUser | null;
  profile: StaffProfile | null;
  session: Session | null;
  isLoading: boolean;
  authError: string | null;
  login: (email: string, pass: string) => Promise<{ ok: boolean; message?: string }>;
  logout: (reason?: string) => Promise<void>;
  hasPermission: (module: string, action?: PermissionAction) => boolean;
  refreshProfile: () => Promise<void>;
}

// Fallback baseline permission matrix aligned with DB roles_permissions
const DEFAULT_ROLE_MODULES: Record<string, Record<string, string[]>> = {
  super_admin: {
    workbench: ["view", "create", "edit", "delete", "approve", "export"],
    crm: ["view", "create", "edit", "delete", "approve", "export"],
    operations: ["view", "create", "edit", "delete", "approve", "export"],
    finance: ["view", "create", "edit", "delete", "approve", "export"],
    team: ["view", "create", "edit", "delete", "approve", "export"],
    hr: ["view", "create", "edit", "delete", "approve", "export"],
    settings: ["view", "create", "edit", "delete", "approve", "export"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit", "delete", "approve", "export"],
    approvals: ["view", "create", "edit", "delete", "approve", "export"],
    executive_dashboard: ["view", "export"],
  },
  managing_director: {
    workbench: ["view", "create", "edit", "delete", "approve", "export"],
    crm: ["view", "create", "edit", "delete", "approve", "export"],
    operations: ["view", "create", "edit", "delete", "approve", "export"],
    finance: ["view", "create", "edit", "delete", "approve", "export"],
    team: ["view", "create", "edit", "delete", "approve", "export"],
    hr: ["view", "create", "edit", "delete", "approve", "export"],
    settings: ["view", "create", "edit", "delete", "approve", "export"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit", "delete", "approve", "export"],
    approvals: ["view", "create", "edit", "delete", "approve", "export"],
    executive_dashboard: ["view", "export"],
  },
  admin: {
    workbench: ["view", "create", "edit", "approve", "export"],
    crm: ["view", "create", "edit", "approve", "export"],
    operations: ["view", "create", "edit", "approve", "export"],
    finance: ["view", "create", "edit", "approve", "export"],
    team: ["view", "export"],
    hr: ["view", "create", "edit", "approve", "export"],
    settings: ["view", "edit"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit", "approve", "export"],
    approvals: ["view", "create", "edit", "approve", "export"],
    executive_dashboard: ["view", "export"],
  },
  operations_manager: {
    workbench: ["view", "create", "edit", "approve", "export"],
    crm: ["view", "create", "edit"],
    operations: ["view", "create", "edit", "approve", "export"],
    finance: ["view"],
    hr: ["view", "approve"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit", "approve", "export"],
    approvals: ["view", "create", "edit", "approve"],
    executive_dashboard: ["view", "export"],
  },
  registration_officer: {
    workbench: ["view", "edit"],
    operations: ["view", "create", "edit"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  compliance_officer: {
    workbench: ["view", "edit"],
    operations: ["view", "create", "edit"],
    crm: ["view"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  legal_officer: {
    workbench: ["view", "edit"],
    operations: ["view", "create", "edit"],
    crm: ["view"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  accounts_officer: {
    workbench: ["view", "edit", "export"],
    finance: ["view", "create", "edit", "approve", "export"],
    operations: ["view"],
    hr: ["view", "create"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create", "edit", "approve"],
  },
  accountant: {
    workbench: ["view", "edit", "export"],
    finance: ["view", "create", "edit", "approve", "export"],
    operations: ["view"],
    hr: ["view", "create"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create", "edit", "approve"],
  },
  client_service_officer: {
    workbench: ["view", "edit"],
    crm: ["view", "create", "edit"],
    operations: ["view", "create"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  receptionist_support: {
    workbench: ["view", "edit"],
    crm: ["view", "create", "edit"],
    operations: ["view", "create"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  marketing_officer: {
    workbench: ["view"],
    crm: ["view", "create", "edit", "export"],
    hr: ["view", "create"],
    reports: ["view", "export"],
    knowledge_base: ["view", "create", "edit"],
    approvals: ["view", "create"],
  },
  viewer: {
    workbench: ["view"],
    crm: ["view"],
    operations: ["view"],
    finance: ["view"],
    hr: ["view", "create"],
    reports: ["view"],
    knowledge_base: ["view"],
    approvals: ["view"],
  },
  customer: {},
};

function normalizeRole(role: string): StaffRole {
  const r = role.toLowerCase().trim();
  if (r === "managing_director" || r === "superadmin" || r === "super_admin") return "super_admin";
  if (r === "compliance_officer") return "registration_officer";
  if (r === "legal_officer") return "registration_officer";
  if (r === "accountant") return "accounts_officer";
  if (r === "receptionist_support") return "client_service_officer";
  return (r as StaffRole) || "viewer";
}

function computeLegacyPermissions(role: StaffRole): SuiteUser["permissions"] {
  const norm = normalizeRole(role);
  if (norm === "super_admin" || norm === "managing_director") {
    return { dashboard: true, referrals: true, clients: true, reports: true, settings: true, users: true };
  }
  if (norm === "admin") {
    return { dashboard: true, referrals: true, clients: true, reports: true, settings: true, users: false };
  }
  if (norm === "operations_manager") {
    return { dashboard: true, referrals: true, clients: true, reports: true, settings: false, users: false };
  }
  if (norm === "accounts_officer") {
    return { dashboard: true, referrals: false, clients: true, reports: true, settings: false, users: false };
  }
  if (norm === "client_service_officer" || norm === "marketing_officer") {
    return { dashboard: true, referrals: true, clients: true, reports: true, settings: false, users: false };
  }
  if (norm === "registration_officer" || norm === "viewer") {
    return { dashboard: true, referrals: false, clients: true, reports: true, settings: false, users: false };
  }
  return { dashboard: true, referrals: false, clients: false, reports: false, settings: false, users: false };
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [permissionsList, setPermissionsList] = useState<RolePermissionRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showInactivityWarning, setShowInactivityWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(120);

  // Keep track of resolved user ID to prevent redundant resolution calls and avoid races
  const resolvedUidRef = useRef<string | null>(null);

  // Fetch staff profile and role permissions from Supabase with timeout protection (6s)
  const loadStaffProfile = async (
    authUser: SupabaseAuthUser
  ): Promise<{ profile: StaffProfile | null; permissions: RolePermissionRule[]; error?: string }> => {
    if (!supabase) return { profile: null, permissions: [] };

    try {
      let timeoutId: any;
      const timeoutPromise = new Promise<{
        profile: StaffProfile | null;
        permissions: RolePermissionRule[];
        error?: string;
      }>((resolve) => {
        timeoutId = setTimeout(() => {
          resolve({
            profile: null,
            permissions: [],
            error: "Session verification timed out. Please check your network connection and try again.",
          });
        }, 6000);
      });

      const fetchPromise = (async () => {
        const { data, error } = await supabase
          .from("staff_profiles")
          .select("*")
          .eq("auth_uid", authUser.id)
          .maybeSingle();

        if (error) {
          console.error("[Auth] Error fetching staff profile:", error.message);
          return { profile: null, permissions: [], error: error.message };
        }

        // Strict canonical identity resolution: Never match accounts by email alone or fabricate auth_uid.
        if (!data) {
          return {
            profile: null,
            permissions: [],
            error:
              "Access Denied: Your authenticated identity is not linked to a provisioned ABLEBIZ SUITE staff profile. Please ask a Super Administrator to provision or reconcile your account in Staff & RBAC.",
          };
        }

        if (!isStaffAuthProvisioned(data)) {
          return {
            profile: null,
            permissions: [],
            error:
              "Access Denied: Your staff profile is marked as not provisioned. Please contact a Super Administrator to complete Auth reconciliation.",
          };
        }

        const prof = data as StaffProfile;
        let perms: RolePermissionRule[] = [];

        try {
          const { data: permData } = await supabase
            .from("roles_permissions")
            .select("*")
            .eq("role", prof.role);

          if (permData && Array.isArray(permData)) {
            perms = permData as RolePermissionRule[];
          }
        } catch (permErr) {
          console.warn("[Auth] Could not load roles_permissions:", permErr);
        }

        return { profile: prof, permissions: perms };
      })();

      const result = await Promise.race([fetchPromise, timeoutPromise]);
      clearTimeout(timeoutId);
      return result;
    } catch (err: any) {
      console.error("[Auth] Unexpected profile resolution error:", err);
      return { profile: null, permissions: [], error: err?.message || "Unexpected authentication error." };
    }
  };

  useEffect(() => {
    // Clear any legacy mock credentials from browser storage
    try {
      localStorage.removeItem("ablebiz_auth_users");
      sessionStorage.removeItem("ablebiz_auth_user");
    } catch {
      // Ignore storage errors
    }

    if (!supabaseEnabled || !supabase) {
      setIsLoading(false);
      return;
    }

    let mounted = true;

    // Helper to resolve session and profile cleanly outside of any auth locks
    const syncSession = async (sess: Session | null) => {
      if (!mounted) return;

      if (!sess?.user) {
        resolvedUidRef.current = null;
        setSession(null);
        setProfile(null);
        setPermissionsList([]);
        setIsLoading(false);
        return;
      }

      // If already resolved for this user, do not redundantly re-query (avoid stale closure on profile)
      if (resolvedUidRef.current === sess.user.id) {
        setSession(sess);
        setIsLoading(false);
        return;
      }

      setSession(sess);

      try {
        const { profile: prof, permissions: perms, error: profErr } = await loadStaffProfile(sess.user);
        if (!mounted) return;

        if (profErr) {
          console.warn("[Auth] Staff profile resolution error:", profErr);
          resolvedUidRef.current = null;
          setAuthError(profErr);
          setProfile(null);
          setPermissionsList([]);
        } else if (prof && (!prof.is_active || (prof.role as string) === "customer")) {
          const denyMsg = !prof.is_active
            ? "Access Denied: Your staff profile has been deactivated. Please contact management."
            : "Access Denied: Customer accounts do not have access to the internal ABLEBIZ SUITE portal.";
          resolvedUidRef.current = null;
          setAuthError(denyMsg);
          setProfile(null);
          setPermissionsList([]);
          setSession(null);
          supabase.auth.signOut({ scope: "local" }).catch(() => {});
        } else if (prof) {
          resolvedUidRef.current = sess.user.id;
          setProfile(prof);
          setPermissionsList(perms);
          setAuthError(null);
          recordUserActivity(false);
        } else {
          resolvedUidRef.current = null;
          setProfile(null);
          setPermissionsList([]);
        }
      } catch (err) {
        console.error("[Auth] Unexpected syncSession error:", err);
        if (mounted) {
          setProfile(null);
          setPermissionsList([]);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };

    // 1. Initial Session Check on mount/reload with invalid token recovery
    if (isSessionExpiredByInactivity()) {
      console.warn("[Auth] Initial mount check: session expired due to inactivity while away.");
      supabase.auth.signOut({ scope: "local" }).catch(() => {});
      clearActivityTracker();
      resolvedUidRef.current = null;
      setSession(null);
      setProfile(null);
      setPermissionsList([]);
      setIsLoading(false);
      return;
    }

    supabase.auth
      .getSession()
      .then(({ data: { session: initSession }, error }) => {
        if (!mounted) return;
        if (error) {
          console.warn("[Auth] Initial session resolution:", error.message);
          // If refresh token is expired, revoked, or missing, purge stale local session
          if (
            error.message?.includes("Refresh Token") ||
            error.message?.includes("refresh_token_not_found") ||
            error.message?.includes("Invalid Refresh Token")
          ) {
            supabase.auth.signOut({ scope: "local" }).catch(() => {});
          }
          resolvedUidRef.current = null;
          setSession(null);
          setProfile(null);
          setPermissionsList([]);
          setIsLoading(false);
          return;
        }
        syncSession(initSession);
      })
      .catch((err) => {
        console.warn("[Auth] Unexpected getSession rejection:", err?.message || err);
        if (
          err?.message?.includes("Refresh Token") ||
          err?.message?.includes("refresh_token_not_found") ||
          err?.message?.includes("Invalid Refresh Token")
        ) {
          supabase.auth.signOut({ scope: "local" }).catch(() => {});
        }
        if (mounted) {
          resolvedUidRef.current = null;
          setSession(null);
          setProfile(null);
          setPermissionsList([]);
          setIsLoading(false);
        }
      });

    // 2. Auth State Change Listener (STRICTLY SYNCHRONOUS AND LIGHTWEIGHT)
    // Never run async PostgREST queries directly inside the callback!
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, currentSession) => {
      if (!mounted) return;

      if (event === "SIGNED_OUT" || !currentSession) {
        resolvedUidRef.current = null;
        setSession(null);
        setProfile(null);
        setPermissionsList([]);
        setAuthError(null);
        setIsLoading(false);
        return;
      }

      setSession(currentSession);

      // Defer profile sync outside the auth callback execution stack
      // so the auth lock is released immediately.
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        setTimeout(() => {
          if (mounted) {
            syncSession(currentSession);
          }
        }, 0);
      }
    });

    // 3. Absolute safety net timer (7 seconds): loading must NEVER be true forever under any circumstance
    const safetyTimer = setTimeout(() => {
      if (mounted && isLoading) {
        console.warn("[Auth] Safety timer triggered: concluding session verification");
        setIsLoading(false);
      }
    }, 7000);

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, []);

  // 4. Inactivity Monitoring, Multi-Tab Sync & Sleep/Wake Detection
  useEffect(() => {
    if (!session?.user || !profile) {
      setShowInactivityWarning(false);
      return;
    }

    // Check if computer was shut down or slept past the inactivity limit
    if (isSessionExpiredByInactivity()) {
      console.warn("[Auth] Inactivity limit exceeded while away. Logging out.");
      logout("inactivity");
      return;
    }

    recordUserActivity(false);

    // Throttle user activity events (max once every 2.5s) to preserve performance
    let lastRecorded = Date.now();
    const handleMeaningfulActivity = () => {
      const now = Date.now();
      if (now - lastRecorded > 2500) {
        lastRecorded = now;
        recordUserActivity(true);
        if (showInactivityWarning) {
          setShowInactivityWarning(false);
        }
      }
    };

    const activityEvents = ["mousedown", "keydown", "touchstart", "scroll", "wheel", "mousemove"];
    activityEvents.forEach((ev) => {
      window.addEventListener(ev, handleMeaningfulActivity, { passive: true });
    });

    // 1-second ticker to check countdown
    const ticker = setInterval(() => {
      const remainingSecs = getRemainingInactivitySeconds();
      setRemainingSeconds(remainingSecs);

      if (remainingSecs <= 0) {
        clearInterval(ticker);
        console.warn("[Auth] Inactivity timeout reached. Logging out.");
        logout("inactivity");
      } else if (remainingSecs <= Math.floor(INACTIVITY_WARNING_MS / 1000)) {
        setShowInactivityWarning(true);
      } else if (showInactivityWarning) {
        setShowInactivityWarning(false);
      }
    }, 1000);

    // Multi-tab synchronization
    const unsubscribeBroadcast = subscribeToAuthBroadcast((msg) => {
      if (msg.type === "LOGOUT") {
        console.log("[Auth] Cross-tab logout signal received");
        logout(msg.reason || "cross_tab");
      } else if (msg.type === "ACTIVITY_PING") {
        lastRecorded = msg.timestamp;
        setShowInactivityWarning(false);
      } else if (msg.type === "SESSION_EXTENDED") {
        setShowInactivityWarning(false);
      }
    });

    // Visibility / Focus handler (detects wake-up from sleep or tab switch)
    const handleVisibilityChange = async () => {
      if (document.visibilityState === "visible") {
        if (isSessionExpiredByInactivity()) {
          console.warn("[Auth] Inactivity threshold exceeded upon return");
          logout("inactivity");
          return;
        }

        // Validate token refresh if access token expired while away
        if (supabase && session?.expires_at && session.expires_at * 1000 < Date.now()) {
          try {
            const { data: refData, error: refErr } = await supabase.auth.refreshSession();
            if (refErr || !refData.session) {
              console.warn("[Auth] Refresh token expired while away:", refErr?.message);
              logout("session_expired");
            } else {
              setSession(refData.session);
            }
          } catch {
            logout("session_expired");
          }
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleVisibilityChange);

    return () => {
      activityEvents.forEach((ev) => {
        window.removeEventListener(ev, handleMeaningfulActivity);
      });
      clearInterval(ticker);
      unsubscribeBroadcast();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleVisibilityChange);
    };
  }, [session?.user?.id, profile?.id]);

  const refreshProfile = async () => {
    if (!supabase) return;
    // Only engage full-screen auth loading when no staff profile is currently hydrated.
    // Otherwise refresh silently in place so ProtectedRoute does NOT unmount the active workspace.
    const shouldBlockUi = !profile;
    if (shouldBlockUi) {
      setIsLoading(true);
    }
    try {
      const {
        data: { session: curSession },
      } = await supabase.auth.getSession();
      if (curSession?.user) {
        setSession(curSession);
        const { profile: prof, permissions: perms, error } = await loadStaffProfile(curSession.user);
        if (prof) {
          resolvedUidRef.current = curSession.user.id;
          setProfile(prof);
          setPermissionsList(perms);
          setAuthError(null);
        } else {
          resolvedUidRef.current = null;
          setProfile(null);
          setPermissionsList([]);
          if (error) setAuthError(error);
        }
      } else {
        resolvedUidRef.current = null;
        setSession(null);
        setProfile(null);
        setPermissionsList([]);
      }
    } catch (err: any) {
      console.error("[Auth] refreshProfile error:", err);
      setAuthError(err?.message || "Failed to refresh profile.");
    } finally {
      if (shouldBlockUi) {
        setIsLoading(false);
      }
    }
  };

  const login = async (email: string, pass: string): Promise<{ ok: boolean; message?: string }> => {
    if (!supabaseEnabled || !supabase) {
      const msg = supabaseConfigError || "Authentication service is currently unavailable.";
      setAuthError(msg);
      return { ok: false, message: msg };
    }

    setAuthError(null);

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password: pass,
    });

    if (error) {
      const msg = error.message.includes("Invalid login credentials")
        ? "Invalid email or password. Please verify your credentials."
        : error.message;
      setAuthError(msg);
      return { ok: false, message: msg };
    }

    if (!data.session?.user) {
      return { ok: false, message: "Authentication failed. No active session returned." };
    }

    // Resolve staff profile and permissions directly outside of onAuthStateChange
    const { profile: prof, permissions: perms, error: profErr } = await loadStaffProfile(data.session.user);

    if (profErr) {
      await supabase.auth.signOut();
      setIsLoading(false);
      setAuthError(profErr);
      return { ok: false, message: profErr };
    }

    if (!prof) {
      await supabase.auth.signOut();
      setIsLoading(false);
      const msg = "Access Denied: Your account is not configured as an authorized ABLEBIZ SUITE staff profile.";
      setAuthError(msg);
      return { ok: false, message: msg };
    }

    if (!prof.is_active) {
      await supabase.auth.signOut();
      setIsLoading(false);
      const msg = "Access Denied: Your staff profile has been deactivated. Please contact management.";
      setAuthError(msg);
      return { ok: false, message: msg };
    }

    if ((prof.role as string) === "customer") {
      await supabase.auth.signOut();
      setIsLoading(false);
      const msg = "Access Denied: Customer accounts do not have access to the internal ABLEBIZ SUITE portal.";
      setAuthError(msg);
      return { ok: false, message: msg };
    }

    resolvedUidRef.current = data.session.user.id;
    setSession(data.session);
    setProfile(prof);
    setPermissionsList(perms);
    setAuthError(null);
    setIsLoading(false);
    recordUserActivity(true);
    broadcastAuthMessage({ type: "LOGIN", userId: prof.id });
    return { ok: true };
  };

  const logout = async (reason?: string) => {
    resolvedUidRef.current = null;
    setProfile(null);
    setSession(null);
    setPermissionsList([]);
    setAuthError(null);
    setIsLoading(false);
    setShowInactivityWarning(false);
    clearActivityTracker();

    // Broadcast logout across tabs
    broadcastAuthMessage({ type: "LOGOUT", reason });

    if (supabase) {
      try {
        await supabase.auth.signOut({ scope: "global" });
      } catch (err) {
        console.warn("[Auth] Global signOut error, falling back to local:", err);
        try {
          await supabase.auth.signOut({ scope: "local" });
        } catch {
          // Ignore
        }
      }
    }

    // Purge local storage tokens
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith("sb-") || k.startsWith("ablebiz_"))) {
          if (k !== "ablebiz_theme") {
            keysToRemove.push(k);
          }
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      sessionStorage.clear();
    } catch {
      // Ignore
    }

    // Redirect to login if on protected route
    if (typeof window !== "undefined") {
      const currentPath = window.location.pathname;
      if (currentPath.startsWith("/admin") && !currentPath.startsWith("/admin/login")) {
        const query = reason ? `?reason=${encodeURIComponent(reason)}` : "?reason=logout";
        window.location.href = `/admin/login${query}`;
      }
    }
  };

  const hasPermission = (module: string, action: PermissionAction = "view"): boolean => {
    if (!profile || !profile.is_active) return false;

    const norm = normalizeRole(profile.role);
    if (norm === "super_admin" || norm === "managing_director") return true;

    // Check database permission rules first
    if (permissionsList.length > 0) {
      const rule = permissionsList.find((p) => p.module === module);
      if (rule) {
        if (action === "view") {
          if (rule.can_view) return true;
          // Scoped BI reporting workspace is accessible to all active canonical staff roles
          if (module === "reports" && (profile.role as string) !== "customer") {
            const fallbackRules = DEFAULT_ROLE_MODULES[norm] || DEFAULT_ROLE_MODULES[profile.role];
            if (fallbackRules?.reports?.includes("view")) return true;
          }
          return false;
        }
        if (action === "create") return rule.can_create;
        if (action === "edit") return rule.can_edit;
        if (action === "delete") return rule.can_delete;
        if (action === "approve") return rule.can_approve;
        if (action === "export") return rule.can_export;
      }
    }

    // Fallback to role-module defaults
    const roleRules = DEFAULT_ROLE_MODULES[norm] || DEFAULT_ROLE_MODULES[profile.role];
    if (!roleRules) return false;
    const actions = roleRules[module];
    return actions ? actions.includes(action) : false;
  };

  const suiteUser: SuiteUser | null = useMemo(() => {
    if (!profile || !profile.is_active) return null;
    return {
      id: profile.id,
      authUid: profile.auth_uid,
      name: profile.full_name,
      email: profile.email,
      role: profile.role,
      department: profile.department,
      phone: profile.phone,
      isActive: profile.is_active,
      avatarUrl: profile.avatar_url,
      permissions: computeLegacyPermissions(profile.role),
    };
  }, [profile]);

  const value = useMemo(
    () => ({
      user: suiteUser,
      profile,
      session,
      isLoading,
      authError,
      login,
      logout,
      hasPermission,
      refreshProfile,
    }),
    [suiteUser, profile, session, isLoading, authError, permissionsList]
  );

  const handleContinueSession = () => {
    recordUserActivity(true);
    setShowInactivityWarning(false);
    broadcastAuthMessage({ type: "SESSION_EXTENDED" });
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      <InactivityWarningModal
        isOpen={showInactivityWarning}
        remainingSeconds={remainingSeconds}
        onContinue={handleContinueSession}
        onLogout={() => logout("manual")}
      />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
