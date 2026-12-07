import { normalizeStaffRole, type CanonicalStaffRole } from "../auth/roleConfig";
import type { StaffProfile } from "../auth/AuthContext";

export type HrPermissionKey =
  | "view_hr_overview"
  | "view_staff_directory"
  | "view_own_profile"
  | "view_other_staff_profile"
  | "edit_permitted_hr_profile_fields"
  | "edit_staff_hr_metadata"
  | "manage_attendance_records"
  | "submit_leave_requests"
  | "review_decide_leave_requests"
  | "manage_hr_documents"
  | "publish_announcements"
  | "view_export_hr_reports"
  | "export_hr_reports"
  | "configure_hr_policies"
  // HR Financial Management permissions
  | "view_hr_finance"
  | "manage_compensation"
  | "configure_payroll_rules"
  | "prepare_payroll"
  | "approve_payroll"
  | "confirm_payroll_payment"
  | "manage_deductions"
  | "approve_loans_benefits"
  | "disburse_loans_benefits"
  | "view_hr_financial_reports"
  | "export_hr_financial_reports";

export type HrManagementTab =
  | "overview"
  | "directory"
  | "attendance"
  | "leave"
  | "documents"
  | "announcements"
  | "reports"
  | "settings"
  | "finance-overview"
  | "compensation"
  | "payroll"
  | "benefits"
  | "loans"
  | "deductions"
  | "finance-reports";

export type HrNavigationCategoryId =
  | "overview"
  | "people"
  | "finance"
  | "time"
  | "admin";

export interface HrNavigationCategorySpec {
  id: HrNavigationCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  tabs: HrManagementTab[];
}

/**
 * Five logical enterprise HR Workspace navigation categories:
 * A. Overview -> HR Overview dashboard
 * B. People & Records -> Staff Directory, Documents, Announcements
 * C. Compensation & Finance -> Financial Overview, Compensation, Payroll, Benefits & Welfare, Loans & Advances, Deductions, HR Finance Reports
 * D. Time & Attendance -> Attendance, Leave Management
 * E. Reports & Administration -> HR Reports, HR Settings
 */
export const HR_NAVIGATION_CATEGORIES: HrNavigationCategorySpec[] = [
  {
    id: "overview",
    label: "Overview",
    shortLabel: "Overview",
    description: "Workforce KPIs, milestones & HR action summary",
    tabs: ["overview"],
  },
  {
    id: "people",
    label: "People & Records",
    shortLabel: "People",
    description: "Staff directory, employment vault & announcements",
    tabs: ["directory", "documents", "announcements"],
  },
  {
    id: "finance",
    label: "Compensation & Finance",
    shortLabel: "Finance",
    description: "Payroll, compensation, benefits, loans & deductions",
    tabs: [
      "finance-overview",
      "compensation",
      "payroll",
      "benefits",
      "loans",
      "deductions",
      "finance-reports",
    ],
  },
  {
    id: "time",
    label: "Time & Attendance",
    shortLabel: "Time",
    description: "Daily attendance logs, corrections & leave governance",
    tabs: ["attendance", "leave"],
  },
  {
    id: "admin",
    label: "Reports & Administration",
    shortLabel: "Admin",
    description: "Workforce analytics, exports & HR policy settings",
    tabs: ["reports", "settings"],
  },
];

export type HrPortalTab =
  | "profile"
  | "attendance"
  | "leave"
  | "documents"
  | "announcements"
  | "responsibilities"
  | "my-compensation"
  | "my-benefits"
  | "my-loans";

export interface HrRolePermissionMatrixEntry {
  role: CanonicalStaffRole;
  view_hr_overview: boolean;
  view_staff_directory: boolean;
  view_own_profile: boolean;
  view_other_staff_profile: boolean;
  view_other_private_details: boolean;
  edit_permitted_hr_profile_fields: boolean; // Own self-service personal fields
  edit_staff_hr_metadata: boolean; // Management employment metadata (non-role/non-status)
  manage_attendance_records: boolean;
  submit_leave_requests: boolean;
  review_decide_leave_requests: boolean;
  manage_hr_documents: boolean;
  publish_announcements: boolean;
  view_export_hr_reports: boolean;
  export_hr_reports: boolean;
  configure_hr_policies: boolean;
  // HR Financial Management permissions
  view_hr_finance: boolean;
  manage_compensation: boolean;
  configure_payroll_rules: boolean;
  prepare_payroll: boolean;
  approve_payroll: boolean;
  confirm_payroll_payment: boolean;
  manage_deductions: boolean;
  approve_loans_benefits: boolean;
  disburse_loans_benefits: boolean;
  view_hr_financial_reports: boolean;
  export_hr_financial_reports: boolean;
  scopeDescription: string;
}

/**
 * Authoritative HR & HR-Finance Permission Matrix across all 8 canonical ABLEBIZ SUITE roles.
 * Enforces strict least privilege and financial separation of duties:
 * - super_admin (MD): Full executive HR & Payroll approval, configurable Nigerian payroll rules,
 *   payment confirmation, and maker-checker final sign-off.
 * - admin (HR / System Admin): Operational HR, compensation setup (non-super_admin), payroll prep,
 *   deductions, non-executive loan/benefit approval (cannot unilaterally approve payroll runs or
 *   mark disbursements as paid).
 * - accounts_officer (Finance / Accounts): Scoped HR Financial workspace ONLY (payroll prep,
 *   payment confirmation -> Finance Expenses, loan disbursement/repayment, deductions, HR financial
 *   reports). Zero access to private HR personal details, disciplinary docs, or leave decisions.
 * - operations_manager: Operational HR oversight ONLY (zero access to employee salaries, payroll,
 *   payslips, loans, or HR financial reports).
 * - Ordinary staff (registration_officer, client_service_officer, marketing_officer, viewer):
 *   Strict Employee Self-Service Portal ONLY (own profile, compensation, payslips, benefits/claims,
 *   loans, deductions).
 */
export const HR_PERMISSION_MATRIX: Record<CanonicalStaffRole, HrRolePermissionMatrixEntry> = {
  super_admin: {
    role: "super_admin",
    view_hr_overview: true,
    view_staff_directory: true,
    view_own_profile: true,
    view_other_staff_profile: true,
    view_other_private_details: true,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: true,
    manage_attendance_records: true,
    submit_leave_requests: true,
    review_decide_leave_requests: true,
    manage_hr_documents: true,
    publish_announcements: true,
    view_export_hr_reports: true,
    export_hr_reports: true,
    configure_hr_policies: true,
    view_hr_finance: true,
    manage_compensation: true,
    configure_payroll_rules: true,
    prepare_payroll: true,
    approve_payroll: true,
    confirm_payroll_payment: true,
    manage_deductions: true,
    approve_loans_benefits: true,
    disburse_loans_benefits: true,
    view_hr_financial_reports: true,
    export_hr_financial_reports: true,
    scopeDescription:
      "Full executive HR & Payroll authority, configurable Nigerian statutory rules, payroll approval, Finance payment confirmation, confidential vault, and maker-checker sign-off.",
  },
  admin: {
    role: "admin",
    view_hr_overview: true,
    view_staff_directory: true,
    view_own_profile: true,
    view_other_staff_profile: true,
    view_other_private_details: true,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: true,
    manage_attendance_records: true,
    submit_leave_requests: true,
    review_decide_leave_requests: true,
    manage_hr_documents: true,
    publish_announcements: true,
    view_export_hr_reports: true,
    export_hr_reports: true,
    configure_hr_policies: false,
    view_hr_finance: true,
    manage_compensation: true,
    configure_payroll_rules: false,
    prepare_payroll: true,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: true,
    approve_loans_benefits: true,
    disburse_loans_benefits: false,
    view_hr_financial_reports: true,
    export_hr_financial_reports: true,
    scopeDescription:
      "Operational HR & Payroll preparation (directory, compensation for non-executive staff, payroll drafting, deductions, non-executive loan/benefit review, HR financial reports). Payroll approval requires Super Admin; payment confirmation requires Finance/Super Admin.",
  },
  operations_manager: {
    role: "operations_manager",
    view_hr_overview: true,
    view_staff_directory: true,
    view_own_profile: true,
    view_other_staff_profile: true,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: true,
    submit_leave_requests: true,
    review_decide_leave_requests: true,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: true,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: false,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: false,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: false,
    approve_loans_benefits: false,
    disburse_loans_benefits: false,
    view_hr_financial_reports: false,
    export_hr_financial_reports: false,
    scopeDescription:
      "Team operations oversight: HR overview, operational directory (excluding private/financial salary records), team attendance, operational leave review, and summary reports.",
  },
  accounts_officer: {
    role: "accounts_officer",
    view_hr_overview: false,
    view_staff_directory: false,
    view_own_profile: true,
    view_other_staff_profile: false,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: false,
    submit_leave_requests: true,
    review_decide_leave_requests: false,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: false,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: true,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: true,
    approve_payroll: false,
    confirm_payroll_payment: true,
    manage_deductions: true,
    approve_loans_benefits: false,
    disburse_loans_benefits: true,
    view_hr_financial_reports: true,
    export_hr_financial_reports: true,
    scopeDescription:
      "Finance & Payroll treasury scope: payroll preparation, Finance payment confirmation, loan disbursement & repayments, benefit payment confirmation, deductions, and HR financial reporting. No access to private HR personal/disciplinary files.",
  },
  registration_officer: {
    role: "registration_officer",
    view_hr_overview: false,
    view_staff_directory: false,
    view_own_profile: true,
    view_other_staff_profile: false,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: false,
    submit_leave_requests: true,
    review_decide_leave_requests: false,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: false,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: false,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: false,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: false,
    approve_loans_benefits: false,
    disburse_loans_benefits: false,
    view_hr_financial_reports: false,
    export_hr_financial_reports: false,
    scopeDescription:
      "Self-service access via My Staff Portal (own profile, compensation, payslips, benefits/claims, loans, deductions, attendance, leave, personal documents, and announcements).",
  },
  client_service_officer: {
    role: "client_service_officer",
    view_hr_overview: false,
    view_staff_directory: false,
    view_own_profile: true,
    view_other_staff_profile: false,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: false,
    submit_leave_requests: true,
    review_decide_leave_requests: false,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: false,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: false,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: false,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: false,
    approve_loans_benefits: false,
    disburse_loans_benefits: false,
    view_hr_financial_reports: false,
    export_hr_financial_reports: false,
    scopeDescription:
      "Self-service access via My Staff Portal (own profile, compensation, payslips, benefits/claims, loans, deductions, attendance, leave, personal documents, and announcements).",
  },
  marketing_officer: {
    role: "marketing_officer",
    view_hr_overview: false,
    view_staff_directory: false,
    view_own_profile: true,
    view_other_staff_profile: false,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: false,
    submit_leave_requests: true,
    review_decide_leave_requests: false,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: false,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: false,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: false,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: false,
    approve_loans_benefits: false,
    disburse_loans_benefits: false,
    view_hr_financial_reports: false,
    export_hr_financial_reports: false,
    scopeDescription:
      "Self-service access via My Staff Portal (own profile, compensation, payslips, benefits/claims, loans, deductions, attendance, leave, personal documents, and announcements).",
  },
  viewer: {
    role: "viewer",
    view_hr_overview: false,
    view_staff_directory: false,
    view_own_profile: true,
    view_other_staff_profile: false,
    view_other_private_details: false,
    edit_permitted_hr_profile_fields: true,
    edit_staff_hr_metadata: false,
    manage_attendance_records: false,
    submit_leave_requests: true,
    review_decide_leave_requests: false,
    manage_hr_documents: false,
    publish_announcements: false,
    view_export_hr_reports: false,
    export_hr_reports: false,
    configure_hr_policies: false,
    view_hr_finance: false,
    manage_compensation: false,
    configure_payroll_rules: false,
    prepare_payroll: false,
    approve_payroll: false,
    confirm_payroll_payment: false,
    manage_deductions: false,
    approve_loans_benefits: false,
    disburse_loans_benefits: false,
    view_hr_financial_reports: false,
    export_hr_financial_reports: false,
    scopeDescription:
      "Self-service access via My Staff Portal (own profile, compensation, payslips, benefits/claims, loans, deductions, attendance, leave, personal documents, and announcements).",
  },
};

export function getHrPermissions(roleStr: string | null | undefined): HrRolePermissionMatrixEntry {
  const canonical = normalizeStaffRole(roleStr);
  return HR_PERMISSION_MATRIX[canonical] || HR_PERMISSION_MATRIX.viewer;
}

export function hasHrPermission(roleStr: string | null | undefined, key: HrPermissionKey): boolean {
  const perms = getHrPermissions(roleStr);
  return Boolean(perms[key]);
}

export function canAccessHrManagementWorkspace(roleStr: string | null | undefined): boolean {
  const perms = getHrPermissions(roleStr);
  return perms.view_hr_overview || perms.view_staff_directory || perms.view_hr_finance;
}

export function getDefaultHrManagementTab(roleStr: string | null | undefined): HrManagementTab {
  const perms = getHrPermissions(roleStr);
  if (perms.view_hr_overview) return "overview";
  if (perms.view_hr_finance) return "finance-overview";
  return "overview";
}

export function canAccessHrManagementTab(
  roleStr: string | null | undefined,
  tab: HrManagementTab
): boolean {
  const perms = getHrPermissions(roleStr);
  if (!canAccessHrManagementWorkspace(roleStr)) return false;

  switch (tab) {
    case "overview":
      return perms.view_hr_overview;
    case "directory":
      return perms.view_staff_directory;
    case "attendance":
      return perms.manage_attendance_records;
    case "leave":
      return perms.review_decide_leave_requests;
    case "documents":
      return perms.manage_hr_documents;
    case "announcements":
      return perms.publish_announcements;
    case "reports":
      return perms.view_export_hr_reports;
    case "settings":
      return perms.configure_hr_policies;
    case "finance-overview":
      return perms.view_hr_finance;
    case "compensation":
      return perms.view_hr_finance;
    case "payroll":
      return perms.view_hr_finance;
    case "benefits":
      return perms.view_hr_finance;
    case "loans":
      return perms.view_hr_finance;
    case "deductions":
      return perms.view_hr_finance;
    case "finance-reports":
      return perms.view_hr_financial_reports;
    default:
      return false;
  }
}

export function getAllowedHrManagementTabs(roleStr: string | null | undefined): HrManagementTab[] {
  const allTabs: HrManagementTab[] = [
    "overview",
    "directory",
    "documents",
    "announcements",
    "finance-overview",
    "compensation",
    "payroll",
    "benefits",
    "loans",
    "deductions",
    "finance-reports",
    "attendance",
    "leave",
    "reports",
    "settings",
  ];
  return allTabs.filter((tab) => canAccessHrManagementTab(roleStr, tab));
}

export function getAuthorizedHrCategories(
  roleStr: string | null | undefined
): Array<HrNavigationCategorySpec & { allowedTabs: HrManagementTab[] }> {
  return HR_NAVIGATION_CATEGORIES.map((category) => ({
    ...category,
    allowedTabs: category.tabs.filter((tab) => canAccessHrManagementTab(roleStr, tab)),
  })).filter((category) => category.allowedTabs.length > 0);
}

export function getHrCategoryForTab(tab: HrManagementTab): HrNavigationCategoryId {
  const found = HR_NAVIGATION_CATEGORIES.find((cat) => cat.tabs.includes(tab));
  return found ? found.id : "overview";
}

export function isHrFinancialTab(tab: HrManagementTab): boolean {
  return [
    "finance-overview",
    "compensation",
    "payroll",
    "benefits",
    "loans",
    "deductions",
    "finance-reports",
  ].includes(tab);
}

/**
 * Evaluates whether a caller can review and decide a specific leave request.
 * Enforces separation of duties (requester cannot approve own request) and role hierarchy.
 */
export function evaluateLeaveDecisionEligibility(
  caller: StaffProfile | null,
  requestStaffId: string,
  requestStaffRole: string | null | undefined,
  activeSuperAdminCount: number
): { allowed: boolean; reason?: string } {
  if (!caller || !caller.is_active) {
    return { allowed: false, reason: "Active staff profile required." };
  }

  const callerCanonical = normalizeStaffRole(caller.role);
  const targetCanonical = normalizeStaffRole(requestStaffRole);
  const perms = getHrPermissions(callerCanonical);

  if (!perms.review_decide_leave_requests) {
    return { allowed: false, reason: "Your role does not have leave review authority." };
  }

  if (caller.id === requestStaffId) {
    if (callerCanonical === "super_admin" && activeSuperAdminCount <= 1) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "Separation of duties: You cannot approve or decide your own leave request.",
    };
  }

  if (callerCanonical === "operations_manager") {
    if (["super_admin", "admin", "operations_manager"].includes(targetCanonical)) {
      return {
        allowed: false,
        reason: "Operations Manager can only decide leave requests for operational officers.",
      };
    }
  }

  if (callerCanonical === "admin" && targetCanonical === "super_admin") {
    return {
      allowed: false,
      reason: "System Administrator cannot decide leave requests for a Super Admin.",
    };
  }

  return { allowed: true };
}

/**
 * Evaluates whether a caller can review and decide a specific attendance correction request.
 */
export function evaluateAttendanceCorrectionEligibility(
  caller: StaffProfile | null,
  requestStaffId: string,
  activeSuperAdminCount: number
): { allowed: boolean; reason?: string } {
  if (!caller || !caller.is_active) {
    return { allowed: false, reason: "Active staff profile required." };
  }

  const callerCanonical = normalizeStaffRole(caller.role);
  const perms = getHrPermissions(callerCanonical);

  if (!perms.manage_attendance_records) {
    return { allowed: false, reason: "Your role is not authorized to review attendance corrections." };
  }

  if (caller.id === requestStaffId) {
    if (callerCanonical === "super_admin" && activeSuperAdminCount <= 1) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "Separation of duties: You cannot approve your own attendance correction request.",
    };
  }

  return { allowed: true };
}

/**
 * Evaluates whether a caller can approve/reject a staff loan, salary advance, benefit, or reimbursement.
 * Strictly prohibits self-approval across ALL roles.
 */
export function evaluateFinancialRequestDecisionEligibility(
  caller: StaffProfile | null,
  targetStaffId: string,
  targetStaffRole: string | null | undefined
): { allowed: boolean; reason?: string } {
  if (!caller || !caller.is_active) {
    return { allowed: false, reason: "Active staff profile required." };
  }
  const callerCanonical = normalizeStaffRole(caller.role);
  const targetCanonical = normalizeStaffRole(targetStaffRole);
  const perms = getHrPermissions(callerCanonical);

  if (!perms.approve_loans_benefits) {
    return { allowed: false, reason: "Your role is not authorized to approve staff financial requests." };
  }
  if (caller.id === targetStaffId) {
    return {
      allowed: false,
      reason: "Separation of duties: Employees cannot approve or decide their own loan, advance, or reimbursement application.",
    };
  }
  if (callerCanonical === "admin" && targetCanonical === "super_admin") {
    return {
      allowed: false,
      reason: "System Administrator cannot approve financial requests for a Super Admin.",
    };
  }
  return { allowed: true };
}

export function canEditTargetStaffHrMetadata(
  callerRole: string | null | undefined,
  targetRole: string | null | undefined
): boolean {
  const callerCanonical = normalizeStaffRole(callerRole);
  const targetCanonical = normalizeStaffRole(targetRole);
  if (callerCanonical === "super_admin") return true;
  if (callerCanonical === "admin" && targetCanonical !== "super_admin") return true;
  return false;
}
