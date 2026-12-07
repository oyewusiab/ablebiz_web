import { supabase, supabaseEnabled } from "./supabaseClient";
import type { StaffProfile } from "../auth/AuthContext";
import { hasHrPermission } from "./hrPermissions";
import { HrSessionExpiredError, isAuthSessionError, isMissingSchemaError } from "./hrService";
import {
  computeEmployeePayrollLine,
  roundMoney,
  type AllowanceLineItem,
  type HrEmployeeCompensation,
  type HrLoanRepayment,
  type HrPayrollItem,
  type HrPayrollRule,
  type HrPayrollRun,
  type HrPayslip,
  type HrSalaryStructure,
  type HrStaffBenefit,
  type HrStaffDeduction,
  type HrStaffLoan,
} from "./hrFinanceEngine";

export interface HrFinanceWorkspaceBundle {
  tablesReady: boolean;
  rules: HrPayrollRule[];
  salaryStructures: HrSalaryStructure[];
  compensations: HrEmployeeCompensation[];
  payrollRuns: HrPayrollRun[];
  payrollItems: HrPayrollItem[];
  payslips: HrPayslip[];
  loans: HrStaffLoan[];
  loanRepayments: HrLoanRepayment[];
  benefits: HrStaffBenefit[];
  deductions: HrStaffDeduction[];
}

async function runHrFinanceQueries(caller: StaffProfile, mode: "management" | "self") {
  const canReadAll = mode === "management" && hasHrPermission(caller.role, "view_hr_finance");

  const [
    rulesRes,
    structuresRes,
    compRes,
    runsRes,
    itemsRes,
    payslipsRes,
    loansRes,
    repaymentsRes,
    benefitsRes,
    deductionsRes,
  ] = await Promise.all([
    canReadAll
      ? supabase.from("hr_payroll_rules").select("*").order("rule_category", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    canReadAll
      ? supabase.from("hr_salary_structures").select("*").order("code", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    canReadAll
      ? supabase
          .from("hr_employee_compensation")
          .select(`
            *,
            staff:staff_profiles!hr_employee_compensation_staff_id_fkey(id, full_name, email, role, department, job_title, is_active),
            structure:hr_salary_structures(id, code, name)
          `)
          .order("effective_from", { ascending: false })
      : supabase
          .from("hr_employee_compensation")
          .select("*")
          .eq("staff_id", caller.id)
          .order("effective_from", { ascending: false }),
    canReadAll
      ? supabase
          .from("hr_payroll_runs")
          .select(`
            *,
            preparer:staff_profiles!hr_payroll_runs_prepared_by_fkey(id, full_name),
            approver:staff_profiles!hr_payroll_runs_approved_by_fkey(id, full_name),
            payer:staff_profiles!hr_payroll_runs_paid_by_fkey(id, full_name)
          `)
          .order("period_year", { ascending: false })
          .order("period_month", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canReadAll
      ? supabase
          .from("hr_payroll_items")
          .select(`
            *,
            staff:staff_profiles!hr_payroll_items_staff_id_fkey(id, full_name, email, department, job_title)
          `)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    canReadAll
      ? supabase
          .from("hr_payslips")
          .select("*")
          .order("period_year", { ascending: false })
          .order("period_month", { ascending: false })
      : supabase
          .from("hr_payslips")
          .select("*")
          .eq("staff_id", caller.id)
          .order("period_year", { ascending: false })
          .order("period_month", { ascending: false }),
    canReadAll
      ? supabase
          .from("hr_staff_loans")
          .select(`
            *,
            staff:staff_profiles!hr_staff_loans_staff_id_fkey(id, full_name, email, role, department),
            reviewer:staff_profiles!hr_staff_loans_reviewed_by_fkey(id, full_name),
            disburser:staff_profiles!hr_staff_loans_disbursed_by_fkey(id, full_name)
          `)
          .order("created_at", { ascending: false })
      : supabase
          .from("hr_staff_loans")
          .select("*")
          .eq("staff_id", caller.id)
          .order("created_at", { ascending: false }),
    canReadAll
      ? supabase.from("hr_loan_repayments").select("*").order("repayment_date", { ascending: false })
      : supabase
          .from("hr_loan_repayments")
          .select("*")
          .eq("staff_id", caller.id)
          .order("repayment_date", { ascending: false }),
    canReadAll
      ? supabase
          .from("hr_staff_benefits")
          .select(`
            *,
            staff:staff_profiles!hr_staff_benefits_staff_id_fkey(id, full_name, email, role, department)
          `)
          .order("created_at", { ascending: false })
      : supabase
          .from("hr_staff_benefits")
          .select("*")
          .eq("staff_id", caller.id)
          .order("created_at", { ascending: false }),
    canReadAll
      ? supabase
          .from("hr_staff_deductions")
          .select(`
            *,
            staff:staff_profiles!hr_staff_deductions_staff_id_fkey(id, full_name, email, department)
          `)
          .order("created_at", { ascending: false })
      : supabase
          .from("hr_staff_deductions")
          .select("*")
          .eq("staff_id", caller.id)
          .order("created_at", { ascending: false }),
  ]);

  return {
    rulesRes,
    structuresRes,
    compRes,
    runsRes,
    itemsRes,
    payslipsRes,
    loansRes,
    repaymentsRes,
    benefitsRes,
    deductionsRes,
  };
}

export async function fetchHrFinanceData(
  caller: StaffProfile,
  mode: "management" | "self"
): Promise<HrFinanceWorkspaceBundle> {
  if (!supabaseEnabled || !supabase) {
    throw new Error("Supabase client unavailable.");
  }

  let res = await runHrFinanceQueries(caller, mode);
  const errs = [
    res.compRes.error,
    res.payslipsRes.error,
    res.loansRes.error,
    res.benefitsRes.error,
    res.deductionsRes.error,
    res.runsRes.error,
  ].filter(Boolean);

  if (errs.some((e) => isAuthSessionError(e))) {
    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
    if (refreshErr || !refreshed?.session) {
      throw new HrSessionExpiredError();
    }
    res = await runHrFinanceQueries(caller, mode);
  }

  if (
    isMissingSchemaError(res.compRes.error) ||
    isMissingSchemaError(res.payslipsRes.error) ||
    isMissingSchemaError(res.loansRes.error)
  ) {
    return {
      tablesReady: false,
      rules: [],
      salaryStructures: [],
      compensations: [],
      payrollRuns: [],
      payrollItems: [],
      payslips: [],
      loans: [],
      loanRepayments: [],
      benefits: [],
      deductions: [],
    };
  }

  const fatalErr = [res.compRes.error, res.payslipsRes.error, res.loansRes.error].find(
    (e) => e && !isMissingSchemaError(e)
  );
  if (fatalErr) {
    if (isAuthSessionError(fatalErr)) throw new HrSessionExpiredError();
    throw new Error(fatalErr.message || "Failed to load HR financial data.");
  }

  return {
    tablesReady: true,
    rules: Array.isArray(res.rulesRes.data) ? (res.rulesRes.data as HrPayrollRule[]) : [],
    salaryStructures: Array.isArray(res.structuresRes.data) ? (res.structuresRes.data as HrSalaryStructure[]) : [],
    compensations: Array.isArray(res.compRes.data) ? (res.compRes.data as HrEmployeeCompensation[]) : [],
    payrollRuns: Array.isArray(res.runsRes.data) ? (res.runsRes.data as HrPayrollRun[]) : [],
    payrollItems: Array.isArray(res.itemsRes.data) ? (res.itemsRes.data as HrPayrollItem[]) : [],
    payslips: Array.isArray(res.payslipsRes.data) ? (res.payslipsRes.data as HrPayslip[]) : [],
    loans: Array.isArray(res.loansRes.data) ? (res.loansRes.data as HrStaffLoan[]) : [],
    loanRepayments: Array.isArray(res.repaymentsRes.data) ? (res.repaymentsRes.data as HrLoanRepayment[]) : [],
    benefits: Array.isArray(res.benefitsRes.data) ? (res.benefitsRes.data as HrStaffBenefit[]) : [],
    deductions: Array.isArray(res.deductionsRes.data) ? (res.deductionsRes.data as HrStaffDeduction[]) : [],
  };
}

// ============================================================================
// 1. SALARY STRUCTURES & VERSIONED COMPENSATION
// ============================================================================

export async function createSalaryStructure(
  caller: StaffProfile,
  input: {
    code: string;
    name: string;
    description?: string;
    default_basic_salary: number;
    default_housing_allowance: number;
    default_transport_allowance: number;
    default_other_allowances?: AllowanceLineItem[];
  }
) {
  if (!hasHrPermission(caller.role, "manage_compensation")) {
    throw new Error("Forbidden: Your role cannot create salary structures.");
  }
  const { error } = await supabase.from("hr_salary_structures").insert({
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    default_basic_salary: roundMoney(input.default_basic_salary),
    default_housing_allowance: roundMoney(input.default_housing_allowance),
    default_transport_allowance: roundMoney(input.default_transport_allowance),
    default_other_allowances: input.default_other_allowances || [],
    created_by: caller.id,
    updated_by: caller.id,
  });
  if (error) throw new Error(error.message);
}

export async function upsertEmployeeCompensation(input: {
  staff_id: string;
  structure_id?: string | null;
  basic_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  other_allowances: AllowanceLineItem[];
  bonus_eligible: boolean;
  commission_eligible: boolean;
  effective_from: string;
  bank_name?: string;
  account_number_masked?: string;
  tax_id_masked?: string;
  pension_pin_masked?: string;
  change_reason?: string;
}) {
  const { data, error } = await supabase.rpc("hr_upsert_employee_compensation", {
    p_staff_id: input.staff_id,
    p_structure_id: input.structure_id || null,
    p_basic_salary: roundMoney(input.basic_salary),
    p_housing_allowance: roundMoney(input.housing_allowance),
    p_transport_allowance: roundMoney(input.transport_allowance),
    p_other_allowances: input.other_allowances || [],
    p_bonus_eligible: input.bonus_eligible,
    p_commission_eligible: input.commission_eligible,
    p_effective_from: input.effective_from,
    p_bank_name: input.bank_name || null,
    p_account_number_masked: input.account_number_masked || null,
    p_tax_id_masked: input.tax_id_masked || null,
    p_pension_pin_masked: input.pension_pin_masked || null,
    p_change_reason: input.change_reason || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// 2. CONFIGURABLE NIGERIAN PAYROLL RULES
// ============================================================================

export async function updatePayrollRule(
  caller: StaffProfile,
  ruleId: string,
  updates: {
    is_active: boolean;
    effective_from: string;
    config_json: Record<string, any>;
    statutory_reference?: string | null;
    notes?: string | null;
  }
) {
  if (!hasHrPermission(caller.role, "configure_payroll_rules")) {
    throw new Error("Forbidden: Only Super Admin can configure statutory payroll rules.");
  }
  const { error } = await supabase
    .from("hr_payroll_rules")
    .update({
      is_active: updates.is_active,
      effective_from: updates.effective_from,
      config_json: updates.config_json,
      statutory_reference: updates.statutory_reference || null,
      notes: updates.notes || null,
      updated_by: caller.id,
    })
    .eq("id", ruleId);
  if (error) throw new Error(error.message);
}

// ============================================================================
// 3. PAYROLL PREPARATION, SUBMISSION, APPROVAL & SEPARATE PAYMENT CONFIRMATION
// ============================================================================

export async function createDraftPayrollRun(
  caller: StaffProfile,
  input: {
    period_year: number;
    period_month: number;
    title: string;
    pay_date: string;
    notes?: string;
    compensations: HrEmployeeCompensation[];
    rules: HrPayrollRule[];
    deductions: HrStaffDeduction[];
    loans: HrStaffLoan[];
    approvedUnpaidBenefits: HrStaffBenefit[];
  }
) {
  if (!hasHrPermission(caller.role, "prepare_payroll")) {
    throw new Error("Forbidden: Your role cannot prepare payroll runs.");
  }

  const periodLabel = `${input.period_year}-${String(input.period_month).padStart(2, "0")}`;
  const periodDate = `${periodLabel}-01`;
  const currentComps = input.compensations.filter(
    (c) => c.is_current && c.staff?.is_active !== false
  );

  if (currentComps.length === 0) {
    throw new Error("No active employees have a current compensation record configured. Set up employee compensation first.");
  }

  const activeRulesSnapshot = input.rules
    .filter((r) => r.is_active)
    .map((r) => ({ rule_code: r.rule_code, rule_name: r.rule_name, config_json: r.config_json }));

  // Compute lines cleanly using the pure engine
  const computedLines = currentComps.map((comp) => {
    const staffBenefits = input.approvedUnpaidBenefits.filter(
      (b) =>
        b.staff_id === comp.staff_id &&
        b.status === "approved" &&
        b.payment_status === "unpaid" &&
        !b.finance_expense_id &&
        !b.payroll_run_id &&
        (b.category === "bonus" || b.category === "commission" || b.category === "welfare_allowance")
    );
    const bonusesTotal = staffBenefits
      .filter((b) => b.category === "bonus")
      .reduce((s, b) => s + Number(b.amount || 0), 0);
    const commissionsTotal = staffBenefits
      .filter((b) => b.category === "commission")
      .reduce((s, b) => s + Number(b.amount || 0), 0);
    const benefitsTotal = staffBenefits
      .filter((b) => b.category === "welfare_allowance")
      .reduce((s, b) => s + Number(b.amount || 0), 0);

    return computeEmployeePayrollLine({
      compensation: comp,
      periodDate,
      rules: input.rules,
      staffDeductions: input.deductions,
      activeLoans: input.loans,
      bonusesTotal,
      commissionsTotal,
      benefitsTotal,
      isIncluded: true,
    });
  });

  const totals = computedLines.reduce(
    (acc, l) => {
      acc.gross += l.gross_pay;
      acc.allowances += l.housing_allowance + l.transport_allowance + l.other_allowances_total;
      acc.bonuses += l.bonuses_total + l.commissions_total + l.benefits_total;
      acc.stat += l.statutory_deductions_total;
      acc.vol += l.voluntary_deductions_total;
      acc.loan += l.loan_deductions_total;
      acc.other += l.other_deductions_total;
      acc.ded += l.total_deductions;
      acc.net += l.net_pay;
      acc.er += l.employer_contributions_total;
      return acc;
    },
    { gross: 0, allowances: 0, bonuses: 0, stat: 0, vol: 0, loan: 0, other: 0, ded: 0, net: 0, er: 0 }
  );

  const { data: run, error: runErr } = await supabase
    .from("hr_payroll_runs")
    .insert({
      period_year: input.period_year,
      period_month: input.period_month,
      period_label: periodLabel,
      title: input.title.trim() || `Monthly Payroll — ${periodLabel}`,
      status: "draft",
      payment_status: "unpaid",
      pay_date: input.pay_date,
      employee_count: computedLines.length,
      total_gross: roundMoney(totals.gross),
      total_allowances: roundMoney(totals.allowances),
      total_bonuses: roundMoney(totals.bonuses),
      total_statutory_deductions: roundMoney(totals.stat),
      total_voluntary_deductions: roundMoney(totals.vol),
      total_loan_deductions: roundMoney(totals.loan),
      total_other_deductions: roundMoney(totals.other),
      total_deductions: roundMoney(totals.ded),
      total_net_pay: roundMoney(totals.net),
      total_employer_contributions: roundMoney(totals.er),
      rules_snapshot: activeRulesSnapshot,
      notes: input.notes?.trim() || null,
      prepared_by: caller.id,
    })
    .select()
    .single();

  if (runErr) throw new Error(runErr.message);

  const itemsPayload = computedLines.map((l) => ({
    payroll_run_id: run.id,
    staff_id: l.staff_id,
    compensation_id: l.compensation_id,
    is_included: l.is_included,
    exclusion_reason: l.exclusion_reason,
    basic_salary: l.basic_salary,
    housing_allowance: l.housing_allowance,
    transport_allowance: l.transport_allowance,
    other_allowances_total: l.other_allowances_total,
    allowances_breakdown: l.allowances_breakdown,
    bonuses_total: l.bonuses_total,
    commissions_total: l.commissions_total,
    benefits_total: l.benefits_total,
    gross_pay: l.gross_pay,
    statutory_deductions_total: l.statutory_deductions_total,
    voluntary_deductions_total: l.voluntary_deductions_total,
    loan_deductions_total: l.loan_deductions_total,
    other_deductions_total: l.other_deductions_total,
    total_deductions: l.total_deductions,
    deductions_breakdown: l.deductions_breakdown,
    employer_contributions_total: l.employer_contributions_total,
    employer_contributions_breakdown: l.employer_contributions_breakdown,
    net_pay: l.net_pay,
    payment_status: "unpaid",
  }));

  const { error: itemsErr } = await supabase.from("hr_payroll_items").insert(itemsPayload);
  if (itemsErr) throw new Error(itemsErr.message);

  return run as HrPayrollRun;
}

export async function togglePayrollItemInclusion(
  itemId: string,
  payrollRunId: string,
  isIncluded: boolean,
  exclusionReason?: string
) {
  const { error } = await supabase
    .from("hr_payroll_items")
    .update({
      is_included: isIncluded,
      exclusion_reason: isIncluded ? null : exclusionReason?.trim() || "Excluded by payroll reviewer",
    })
    .eq("id", itemId);
  if (error) throw new Error(error.message);

  // Recalculate run draft summary totals
  const { data: items, error: fetchErr } = await supabase
    .from("hr_payroll_items")
    .select("*")
    .eq("payroll_run_id", payrollRunId);
  if (fetchErr) throw new Error(fetchErr.message);

  const included = (items || []).filter((i: any) => i.is_included);
  const { error: updErr } = await supabase
    .from("hr_payroll_runs")
    .update({
      employee_count: included.length,
      total_gross: roundMoney(included.reduce((s: number, i: any) => s + Number(i.gross_pay || 0), 0)),
      total_allowances: roundMoney(
        included.reduce(
          (s: number, i: any) =>
            s + Number(i.housing_allowance || 0) + Number(i.transport_allowance || 0) + Number(i.other_allowances_total || 0),
          0
        )
      ),
      total_bonuses: roundMoney(
        included.reduce(
          (s: number, i: any) => s + Number(i.bonuses_total || 0) + Number(i.commissions_total || 0) + Number(i.benefits_total || 0),
          0
        )
      ),
      total_statutory_deductions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.statutory_deductions_total || 0), 0)),
      total_voluntary_deductions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.voluntary_deductions_total || 0), 0)),
      total_loan_deductions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.loan_deductions_total || 0), 0)),
      total_other_deductions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.other_deductions_total || 0), 0)),
      total_deductions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.total_deductions || 0), 0)),
      total_net_pay: roundMoney(included.reduce((s: number, i: any) => s + Number(i.net_pay || 0), 0)),
      total_employer_contributions: roundMoney(included.reduce((s: number, i: any) => s + Number(i.employer_contributions_total || 0), 0)),
    })
    .eq("id", payrollRunId);
  if (updErr) throw new Error(updErr.message);
}

export async function submitPayrollRunForReview(runId: string) {
  const { data, error } = await supabase.rpc("hr_submit_payroll_run", { p_run_id: runId });
  if (error) throw new Error(error.message);
  return data;
}

export async function approvePayrollRun(runId: string, approvalNotes?: string) {
  const { data, error } = await supabase.rpc("hr_approve_payroll_run", {
    p_run_id: runId,
    p_approval_notes: approvalNotes || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function confirmPayrollPayment(input: {
  runId: string;
  paymentReference: string;
  paymentMethod: string;
  paymentDate: string;
  paymentNotes?: string;
}) {
  const { data, error } = await supabase.rpc("hr_confirm_payroll_payment", {
    p_run_id: input.runId,
    p_payment_reference: input.paymentReference.trim(),
    p_payment_method: input.paymentMethod,
    p_payment_date: input.paymentDate,
    p_payment_notes: input.paymentNotes || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function cancelPayrollRun(runId: string, reason?: string) {
  const { data, error } = await supabase.rpc("hr_cancel_payroll_run", {
    p_run_id: runId,
    p_reason: reason || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// 4. STAFF LOANS, SALARY ADVANCES & REPAYMENTS
// ============================================================================

export async function applyForStaffLoan(
  caller: StaffProfile,
  input: {
    loan_type: "staff_loan" | "salary_advance";
    requested_amount: number;
    tenure_months: number;
    reason: string;
  }
) {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const prefix = input.loan_type === "salary_advance" ? "ADV" : "LN";
  const loanNumber = `${prefix}-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${suffix}`;

  const { error } = await supabase.from("hr_staff_loans").insert({
    loan_number: loanNumber,
    staff_id: caller.id,
    loan_type: input.loan_type,
    requested_amount: roundMoney(input.requested_amount),
    tenure_months: Math.max(1, Math.min(60, Math.round(input.tenure_months))),
    reason: input.reason.trim(),
    status: "pending",
    outstanding_balance: 0,
    total_repaid: 0,
  });
  if (error) throw new Error(error.message);
}

export async function decideStaffLoan(input: {
  loanId: string;
  decision: "approved" | "rejected";
  approvedAmount?: number;
  tenureMonths?: number;
  repaymentStartDate?: string;
  comment?: string;
}) {
  const { data, error } = await supabase.rpc("hr_decide_staff_loan", {
    p_loan_id: input.loanId,
    p_decision: input.decision,
    p_approved_amount: input.approvedAmount ?? null,
    p_tenure_months: input.tenureMonths ?? null,
    p_repayment_start_date: input.repaymentStartDate || null,
    p_comment: input.comment || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function disburseStaffLoan(input: {
  loanId: string;
  disbursementReference: string;
  disbursementMethod: string;
  disbursementDate: string;
}) {
  const { data, error } = await supabase.rpc("hr_disburse_staff_loan", {
    p_loan_id: input.loanId,
    p_disbursement_reference: input.disbursementReference.trim(),
    p_disbursement_method: input.disbursementMethod,
    p_disbursement_date: input.disbursementDate,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function recordLoanRepayment(input: {
  loanId: string;
  amount: number;
  source: "manual_early_repayment" | "full_settlement";
  repaymentDate: string;
  paymentReference?: string;
  notes?: string;
}) {
  const { data, error } = await supabase.rpc("hr_record_loan_repayment", {
    p_loan_id: input.loanId,
    p_amount: roundMoney(input.amount),
    p_source: input.source,
    p_repayment_date: input.repaymentDate,
    p_payment_reference: input.paymentReference || null,
    p_notes: input.notes || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// 5. BENEFITS, WELFARE ALLOWANCES & REIMBURSEMENTS
// ============================================================================

export async function submitStaffBenefitOrClaim(
  caller: StaffProfile,
  input: {
    staff_id: string;
    category: HrStaffBenefit["category"];
    title: string;
    description?: string;
    amount: number;
    is_recurring?: boolean;
    effective_date: string;
    eligibility_notes?: string;
    receipt_reference?: string;
  }
) {
  const { error } = await supabase.from("hr_staff_benefits").insert({
    staff_id: input.staff_id,
    category: input.category,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    amount: roundMoney(input.amount),
    is_recurring: Boolean(input.is_recurring),
    effective_date: input.effective_date,
    eligibility_notes: input.eligibility_notes?.trim() || null,
    receipt_reference: input.receipt_reference?.trim() || null,
    status: "pending",
    payment_status: "unpaid",
    requested_by: caller.id,
  });
  if (error) throw new Error(error.message);
}

export async function decideStaffBenefit(input: {
  benefitId: string;
  decision: "approved" | "rejected";
  comment?: string;
}) {
  const { data, error } = await supabase.rpc("hr_decide_staff_benefit", {
    p_benefit_id: input.benefitId,
    p_decision: input.decision,
    p_comment: input.comment || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function confirmBenefitPayment(input: {
  benefitId: string;
  paymentReference: string;
  paymentMethod: string;
  paymentDate: string;
}) {
  const { data, error } = await supabase.rpc("hr_confirm_benefit_payment", {
    p_benefit_id: input.benefitId,
    p_payment_reference: input.paymentReference.trim(),
    p_payment_method: input.paymentMethod,
    p_payment_date: input.paymentDate,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function cancelOwnFinancialRequest(entityType: "loan" | "benefit", recordId: string) {
  const { data, error } = await supabase.rpc("hr_cancel_own_financial_request", {
    p_entity_type: entityType,
    p_record_id: recordId,
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// 6. EMPLOYEE DEDUCTIONS
// ============================================================================

export async function createStaffDeduction(
  caller: StaffProfile,
  input: {
    staff_id: string;
    deduction_type: HrStaffDeduction["deduction_type"];
    name: string;
    calculation_mode: HrStaffDeduction["calculation_mode"];
    amount: number;
    percentage_rate: number;
    schedule_type: HrStaffDeduction["schedule_type"];
    effective_from: string;
    effective_to?: string | null;
    authorization_notes?: string;
  }
) {
  if (!hasHrPermission(caller.role, "manage_deductions")) {
    throw new Error("Forbidden: Your role cannot manage staff deductions.");
  }
  const { error } = await supabase.from("hr_staff_deductions").insert({
    staff_id: input.staff_id,
    deduction_type: input.deduction_type,
    name: input.name.trim(),
    calculation_mode: input.calculation_mode,
    amount: roundMoney(input.amount),
    percentage_rate: Number(input.percentage_rate || 0),
    schedule_type: input.schedule_type,
    effective_from: input.effective_from,
    effective_to: input.effective_to || null,
    is_active: true,
    authorization_notes: input.authorization_notes?.trim() || null,
    created_by: caller.id,
    updated_by: caller.id,
  });
  if (error) throw new Error(error.message);
}

export async function toggleStaffDeductionActive(caller: StaffProfile, deductionId: string, isActive: boolean) {
  if (!hasHrPermission(caller.role, "manage_deductions")) {
    throw new Error("Forbidden: Your role cannot update deductions.");
  }
  const { error } = await supabase
    .from("hr_staff_deductions")
    .update({ is_active: isActive, updated_by: caller.id })
    .eq("id", deductionId);
  if (error) throw new Error(error.message);
}
