import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHrFinancialSummary,
  computeEmployeePayrollLine,
  evaluateConfigurablePayrollRules,
  type HrEmployeeCompensation,
  type HrPayrollRule,
  type HrPayrollRun,
  type HrStaffBenefit,
  type HrStaffDeduction,
  type HrStaffLoan,
} from "../hrFinanceEngine";
import {
  HR_NAVIGATION_CATEGORIES,
  canAccessHrManagementTab,
  canAccessHrManagementWorkspace,
  evaluateFinancialRequestDecisionEligibility,
  getAllowedHrManagementTabs,
  getAuthorizedHrCategories,
  getDefaultHrManagementTab,
  getHrCategoryForTab,
  getHrPermissions,
} from "../hrPermissions";
import { isAuthSessionError } from "../hrService";
import { isChunkLoadError } from "../../components/ErrorBoundary";
import type { StaffProfile } from "../../auth/AuthContext";

function makeStaff(id: string, role: StaffProfile["role"], isActive = true): StaffProfile {
  return {
    id,
    auth_uid: `auth-${id}`,
    email: `${id}@ablebiz-staging.test`,
    full_name: `Test ${id}`,
    role,
    department: "Operations",
    is_active: isActive,
    auth_status: "provisioned",
  };
}

describe("HR Financial Management — Configurable Nigerian Payroll Engine", () => {
  const sampleRulesDisabled: HrPayrollRule[] = [
    {
      id: "r1",
      rule_code: "NG_PENSION_CONTRIBUTION",
      rule_name: "Pension",
      rule_category: "pension",
      is_active: false,
      applies_to: "both",
      effective_from: "2026-01-01",
      config_json: { calculation_base: "bht", employee_rate_percent: 8, employer_rate_percent: 10 },
    },
    {
      id: "r2",
      rule_code: "NG_PAYE_PROGRESSIVE",
      rule_name: "PAYE",
      rule_category: "paye_tax",
      is_active: false,
      applies_to: "employee_deduction",
      effective_from: "2026-01-01",
      config_json: { enable_cra: true, cra_fixed: 200000, cra_percent_of_gross: 1, cra_additional_percent: 20, bands: [{ band_width_annual: 300000, rate_percent: 7 }] },
    },
  ];

  it("applies ZERO statutory deductions when rules are disabled (no hardcoded tax rates)", () => {
    const res = evaluateConfigurablePayrollRules({
      basicSalary: 200000,
      housingAllowance: 100000,
      transportAllowance: 50000,
      grossPay: 350000,
      periodDate: "2026-12-01",
      rules: sampleRulesDisabled,
    });
    assert.equal(res.totalStatutoryDeductions, 0);
    assert.equal(res.totalEmployerContributions, 0);
    assert.equal(res.statutoryDeductions.length, 0);
  });

  it("computes configurable Pension, NHF, and progressive PAYE accurately when activated", () => {
    const activeRules: HrPayrollRule[] = [
      {
        id: "r-pen",
        rule_code: "NG_PENSION_CONTRIBUTION",
        rule_name: "Contributory Pension",
        rule_category: "pension",
        is_active: true,
        applies_to: "both",
        effective_from: "2026-01-01",
        config_json: { calculation_base: "bht", employee_rate_percent: 8, employer_rate_percent: 10 },
      },
      {
        id: "r-nhf",
        rule_code: "NG_NHF_CONTRIBUTION",
        rule_name: "NHF",
        rule_category: "nhf",
        is_active: true,
        applies_to: "employee_deduction",
        effective_from: "2026-01-01",
        config_json: { calculation_base: "basic", employee_rate_percent: 2.5, minimum_monthly_basic_threshold: 3000 },
      },
      {
        id: "r-paye",
        rule_code: "NG_PAYE_PROGRESSIVE",
        rule_name: "PAYE Tax",
        rule_category: "paye_tax",
        is_active: true,
        applies_to: "employee_deduction",
        effective_from: "2026-01-01",
        config_json: {
          enable_cra: false,
          annual_tax_free_allowance: 800000,
          minimum_tax_percent: 0,
          bands: [
            { band_width_annual: 2200000, rate_percent: 15 },
            { band_width_annual: null, rate_percent: 20 },
          ],
        },
      },
    ];

    const res = evaluateConfigurablePayrollRules({
      basicSalary: 200000,
      housingAllowance: 100000,
      transportAllowance: 50000,
      grossPay: 350000,
      periodDate: "2026-12-01",
      rules: activeRules,
    });

    // BHT = 350,000 => 8% employee pension = 28,000; 10% employer pension = 35,000
    // NHF = 2.5% of 200,000 = 5,000
    // Annual gross = 4,200,000; tax-exempt statutory = (28,000 + 5,000)*12 = 396,000; fixed allowance = 800,000
    // Taxable annual = 4,200,000 - 1,196,000 = 3,004,000
    // Band 1: 2,200,000 * 15% = 330,000; Band 2: 804,000 * 20% = 160,800 => Annual PAYE = 490,800 => Monthly = 40,900
    assert.equal(res.totalEmployerContributions, 35000);
    assert.equal(res.totalStatutoryDeductions, 28000 + 5000 + 40900);
  });

  it("computes full payroll line including voluntary deductions and loan installments capped at outstanding balance", () => {
    const comp: HrEmployeeCompensation = {
      id: "comp-1",
      staff_id: "staff-1",
      currency: "NGN",
      pay_frequency: "monthly",
      basic_salary: 200000,
      housing_allowance: 80000,
      transport_allowance: 40000,
      other_allowances: [{ name: "Data Allowance", amount: 20000, taxable: true }],
      other_allowances_total: 20000,
      bonus_eligible: true,
      commission_eligible: false,
      monthly_gross: 340000,
      effective_from: "2026-01-01",
      is_current: true,
    };

    const deductions: HrStaffDeduction[] = [
      {
        id: "ded-1",
        staff_id: "staff-1",
        deduction_type: "voluntary",
        name: "Cooperative Thrift",
        calculation_mode: "fixed_amount",
        amount: 15000,
        percentage_rate: 0,
        schedule_type: "recurring_monthly",
        effective_from: "2026-01-01",
        is_active: true,
      },
      {
        id: "ded-2",
        staff_id: "staff-1",
        deduction_type: "other_authorized",
        name: "Staff Union Levy",
        calculation_mode: "percentage_of_basic",
        amount: 0,
        percentage_rate: 2,
        schedule_type: "recurring_monthly",
        effective_from: "2026-01-01",
        is_active: true,
      },
    ];

    const loans: HrStaffLoan[] = [
      {
        id: "loan-1",
        loan_number: "LN-2026-001",
        staff_id: "staff-1",
        loan_type: "staff_loan",
        requested_amount: 100000,
        approved_amount: 100000,
        tenure_months: 4,
        monthly_installment: 25000,
        reason: "Personal support",
        status: "repaying",
        outstanding_balance: 18000, // less than monthly_installment -> must cap at 18,000!
        total_repaid: 82000,
        repayment_start_date: "2026-09-01",
        created_at: "2026-08-15T00:00:00Z",
      },
    ];

    const line = computeEmployeePayrollLine({
      compensation: comp,
      periodDate: "2026-12-01",
      rules: sampleRulesDisabled,
      staffDeductions: deductions,
      activeLoans: loans,
      bonusesTotal: 10000,
    });

    assert.equal(line.gross_pay, 350000); // 340k + 10k bonus
    assert.equal(line.voluntary_deductions_total, 15000);
    assert.equal(line.other_deductions_total, 4000); // 2% of 200k
    assert.equal(line.loan_deductions_total, 18000); // capped at remaining balance
    assert.equal(line.total_deductions, 37000);
    assert.equal(line.net_pay, 313000);
    assert.equal(line.exceedsGross, false);
  });
});

describe("HR Financial RBAC, Separation of Duties & Navigation Helpers", () => {
  it("enforces strict financial permission boundaries across all 8 canonical roles", () => {
    // Super Admin: full payroll approval & payment confirmation
    const sa = getHrPermissions("super_admin");
    assert.equal(sa.approve_payroll, true);
    assert.equal(sa.confirm_payroll_payment, true);
    assert.equal(sa.configure_payroll_rules, true);

    // Admin: prep + comp + non-exec loan approval, CANNOT approve payroll or confirm payments
    const adm = getHrPermissions("admin");
    assert.equal(adm.prepare_payroll, true);
    assert.equal(adm.manage_compensation, true);
    assert.equal(adm.approve_payroll, false);
    assert.equal(adm.confirm_payroll_payment, false);

    // Accounts Officer: scoped Finance/Payroll tabs ONLY, NO private HR details/leave/settings
    const acc = getHrPermissions("accounts_officer");
    assert.equal(canAccessHrManagementWorkspace("accounts_officer"), true);
    assert.equal(getDefaultHrManagementTab("accounts_officer"), "finance-overview");
    assert.equal(canAccessHrManagementTab("accounts_officer", "finance-overview"), true);
    assert.equal(canAccessHrManagementTab("accounts_officer", "payroll"), true);
    assert.equal(canAccessHrManagementTab("accounts_officer", "finance-reports"), true);
    assert.equal(canAccessHrManagementTab("accounts_officer", "directory"), false);
    assert.equal(canAccessHrManagementTab("accounts_officer", "settings"), false);
    assert.equal(acc.confirm_payroll_payment, true);
    assert.equal(acc.approve_payroll, false);

    // Operations Manager: operational HR ONLY, ZERO financial access
    assert.equal(canAccessHrManagementTab("operations_manager", "overview"), true);
    assert.equal(canAccessHrManagementTab("operations_manager", "payroll"), false);
    assert.equal(canAccessHrManagementTab("operations_manager", "compensation"), false);
    assert.equal(canAccessHrManagementTab("operations_manager", "loans"), false);

    // Ordinary staff: self-service portal ONLY
    for (const role of ["registration_officer", "client_service_officer", "marketing_officer", "viewer"] as const) {
      assert.equal(canAccessHrManagementWorkspace(role), false);
      assert.equal(canAccessHrManagementTab(role, "payroll"), false);
    }
  });

  it("strictly prohibits self-approval on loans/benefits across all roles including super_admin", () => {
    const superAdmin = makeStaff("sa-1", "super_admin");
    const admin = makeStaff("adm-1", "admin");
    const regOfficer = makeStaff("reg-1", "registration_officer");

    // Self-approval ALWAYS denied
    assert.equal(evaluateFinancialRequestDecisionEligibility(superAdmin, "sa-1", "super_admin").allowed, false);
    assert.equal(evaluateFinancialRequestDecisionEligibility(admin, "adm-1", "admin").allowed, false);
    assert.equal(evaluateFinancialRequestDecisionEligibility(regOfficer, "reg-1", "registration_officer").allowed, false);

    // Admin cannot approve Super Admin request
    assert.equal(evaluateFinancialRequestDecisionEligibility(admin, "sa-1", "super_admin").allowed, false);

    // Admin CAN approve ordinary staff request; Super Admin CAN approve Admin/staff request
    assert.equal(evaluateFinancialRequestDecisionEligibility(admin, "reg-1", "registration_officer").allowed, true);
    assert.equal(evaluateFinancialRequestDecisionEligibility(superAdmin, "adm-1", "admin").allowed, true);
  });

  it("summarizes paid vs approved-unpaid payroll and prevents double-counting benefits", () => {
    const runs: HrPayrollRun[] = [
      {
        id: "run-paid",
        period_year: 2026,
        period_month: 11,
        period_label: "2026-11",
        title: "Nov 2026",
        currency: "NGN",
        status: "paid",
        payment_status: "paid",
        employee_count: 2,
        total_gross: 500000,
        total_allowances: 100000,
        total_bonuses: 0,
        total_statutory_deductions: 30000,
        total_voluntary_deductions: 10000,
        total_loan_deductions: 20000,
        total_other_deductions: 0,
        total_deductions: 60000,
        total_net_pay: 440000,
        total_employer_contributions: 25000,
        rules_snapshot: [],
        prepared_by: "adm-1",
        finance_expense_id: "exp-1",
        created_at: "2026-11-25T00:00:00Z",
      },
      {
        id: "run-approved-unpaid",
        period_year: 2026,
        period_month: 12,
        period_label: "2026-12",
        title: "Dec 2026",
        currency: "NGN",
        status: "approved",
        payment_status: "unpaid",
        employee_count: 2,
        total_gross: 500000,
        total_allowances: 100000,
        total_bonuses: 0,
        total_statutory_deductions: 30000,
        total_voluntary_deductions: 10000,
        total_loan_deductions: 0,
        total_other_deductions: 0,
        total_deductions: 40000,
        total_net_pay: 460000,
        total_employer_contributions: 25000,
        rules_snapshot: [],
        prepared_by: "adm-1",
        projected_expense_id: "proj-1",
        created_at: "2026-12-05T00:00:00Z",
      },
    ];
    const benefits: HrStaffBenefit[] = [
      {
        id: "ben-direct",
        staff_id: "reg-1",
        category: "reimbursement",
        title: "Travel claim",
        amount: 15000,
        currency: "NGN",
        is_recurring: false,
        effective_date: "2026-11-10",
        status: "approved",
        payment_status: "paid",
        requested_by: "reg-1",
        finance_expense_id: "exp-2",
        created_at: "2026-11-10T00:00:00Z",
      },
    ];

    const summary = buildHrFinancialSummary({
      payrollRuns: runs,
      compensations: [],
      loans: [],
      benefits,
      deductions: [],
    });

    assert.equal(summary.totalPaidNet, 440000);
    assert.equal(summary.approvedUnpaidPayrollTotal, 460000);
    assert.equal(summary.totalStaffCostPaid, 500000 + 25000 + 15000);
  });

  it("detects expired JWT auth errors and stale JS chunk load errors accurately", () => {
    assert.equal(isAuthSessionError({ code: "PGRST301", message: "JWT expired" }), true);
    assert.equal(isAuthSessionError({ status: 401, message: "Unauthorized" }), true);
    assert.equal(isAuthSessionError({ code: "42P01", message: "relation does not exist" }), false);

    assert.equal(isChunkLoadError(new Error("Failed to fetch dynamically imported module: /assets/SuiteApp-abc.js")), true);
    assert.equal(isChunkLoadError(new Error("ChunkLoadError: Loading chunk 4 failed")), true);
    assert.equal(isChunkLoadError(new Error("Cannot read properties of undefined")), false);
  });
});

describe("HR Workspace — 5-Category Navigation Architecture & Role Isolation", () => {
  it("organizes all 15 HR management sections into exactly 5 logical categories with zero duplicates", () => {
    assert.equal(HR_NAVIGATION_CATEGORIES.length, 5);
    assert.deepEqual(
      HR_NAVIGATION_CATEGORIES.map((c) => c.id),
      ["overview", "people", "finance", "time", "admin"]
    );

    const allTabs = HR_NAVIGATION_CATEGORIES.flatMap((c) => c.tabs);
    assert.equal(allTabs.length, 15);
    assert.equal(new Set(allTabs).size, 15);

    assert.equal(getHrCategoryForTab("overview"), "overview");
    assert.equal(getHrCategoryForTab("directory"), "people");
    assert.equal(getHrCategoryForTab("documents"), "people");
    assert.equal(getHrCategoryForTab("announcements"), "people");
    assert.equal(getHrCategoryForTab("finance-overview"), "finance");
    assert.equal(getHrCategoryForTab("payroll"), "finance");
    assert.equal(getHrCategoryForTab("compensation"), "finance");
    assert.equal(getHrCategoryForTab("benefits"), "finance");
    assert.equal(getHrCategoryForTab("loans"), "finance");
    assert.equal(getHrCategoryForTab("deductions"), "finance");
    assert.equal(getHrCategoryForTab("finance-reports"), "finance");
    assert.equal(getHrCategoryForTab("attendance"), "time");
    assert.equal(getHrCategoryForTab("leave"), "time");
    assert.equal(getHrCategoryForTab("reports"), "admin");
    assert.equal(getHrCategoryForTab("settings"), "admin");
  });

  it("exposes strictly role-authorized categories across super_admin, admin, accounts_officer, operations_manager, and ordinary staff", () => {
    // Super Admin: all 5 categories, all 15 tabs; Admin: all 5 categories, 14 tabs (no HR Settings policy config)
    assert.equal(getAuthorizedHrCategories("super_admin").length, 5);
    assert.equal(getAllowedHrManagementTabs("super_admin").length, 15);
    assert.equal(getAuthorizedHrCategories("admin").length, 5);
    assert.equal(getAllowedHrManagementTabs("admin").length, 14);
    assert.equal(canAccessHrManagementTab("admin", "settings"), false);

    // Accounts Officer: ONLY Compensation & Finance category (7 tabs), default = finance-overview
    const accCats = getAuthorizedHrCategories("accounts_officer");
    assert.deepEqual(accCats.map((c) => c.id), ["finance"]);
    assert.deepEqual(
      accCats[0].allowedTabs,
      ["finance-overview", "compensation", "payroll", "benefits", "loans", "deductions", "finance-reports"]
    );
    assert.equal(getDefaultHrManagementTab("accounts_officer"), "finance-overview");

    // Operations Manager: operational categories ONLY — ZERO finance category and NO settings
    const opsCats = getAuthorizedHrCategories("operations_manager");
    assert.deepEqual(opsCats.map((c) => c.id), ["overview", "people", "time", "admin"]);
    assert.equal(opsCats.some((c) => c.id === "finance"), false);
    assert.equal(canAccessHrManagementTab("operations_manager", "finance-overview"), false);
    assert.equal(canAccessHrManagementTab("operations_manager", "settings"), false);

    // Ordinary staff: zero management categories (self-service portal only)
    for (const role of ["registration_officer", "client_service_officer", "marketing_officer", "viewer"] as const) {
      assert.equal(getAuthorizedHrCategories(role).length, 0);
      assert.equal(getAllowedHrManagementTabs(role).length, 0);
    }
  });
});
