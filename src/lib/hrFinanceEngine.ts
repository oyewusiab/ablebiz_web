/**
 * ABLEBIZ SUITE — Pure HR Financial & Configurable Nigerian Payroll Calculation Engine
 *
 * SECURITY & COMPLIANCE PRINCIPLES:
 * - Zero hardcoded unverified statutory tax rates or contribution assumptions.
 * - All PAYE bands, Pension %, NHF %, NHIS % are read dynamically from `hr_payroll_rules`.
 * - Inactive rules (`is_active === false`) produce ₦0.00 deductions and are never silently applied.
 * - Pure deterministic rounding (2 decimal places) so frontend previews match persisted DB records.
 */

export interface AllowanceLineItem {
  name: string;
  amount: number;
  taxable?: boolean;
}

export interface DeductionLineItem {
  name: string;
  type: "statutory" | "voluntary" | "loan_repayment" | "other_authorized";
  amount: number;
  rule_code?: string;
  loan_id?: string;
  deduction_id?: string;
}

export interface EmployerContributionItem {
  name: string;
  rule_code: string;
  amount: number;
}

export interface ProgressiveTaxBand {
  /** Width of this annual income bracket in NGN; null or <= 0 means "all remaining taxable income". */
  band_width_annual: number | null;
  /** Rate in percent (e.g. 7 means 7%). */
  rate_percent: number;
}

export interface HrPayrollRule {
  id: string;
  rule_code: string;
  rule_name: string;
  rule_category: "paye_tax" | "pension" | "nhf" | "nhis" | "nsitf" | "itf" | "other_statutory";
  is_active: boolean;
  applies_to: "employee_deduction" | "employer_contribution" | "both";
  effective_from: string;
  effective_to?: string | null;
  config_json: Record<string, any>;
  statutory_reference?: string | null;
  notes?: string | null;
}

export interface HrSalaryStructure {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  currency: string;
  default_basic_salary: number;
  default_housing_allowance: number;
  default_transport_allowance: number;
  default_other_allowances: AllowanceLineItem[];
  is_active: boolean;
}

export interface HrEmployeeCompensation {
  id: string;
  staff_id: string;
  structure_id?: string | null;
  currency: string;
  pay_frequency: "monthly" | "biweekly" | "weekly";
  basic_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  other_allowances: AllowanceLineItem[];
  other_allowances_total: number;
  bonus_eligible: boolean;
  commission_eligible: boolean;
  monthly_gross: number;
  effective_from: string;
  effective_to?: string | null;
  is_current: boolean;
  bank_name?: string | null;
  account_number_masked?: string | null;
  tax_id_masked?: string | null;
  pension_pin_masked?: string | null;
  change_reason?: string | null;
  created_at?: string;
  staff?: {
    id: string;
    full_name: string;
    email: string;
    role: string;
    department: string;
    job_title?: string | null;
    is_active: boolean;
  } | null;
  structure?: { id: string; code: string; name: string } | null;
}

export interface HrStaffDeduction {
  id: string;
  staff_id: string;
  deduction_type: "statutory" | "voluntary" | "loan_repayment" | "other_authorized";
  name: string;
  calculation_mode: "fixed_amount" | "percentage_of_basic" | "percentage_of_gross";
  amount: number;
  percentage_rate: number;
  schedule_type: "recurring_monthly" | "one_time";
  effective_from: string;
  effective_to?: string | null;
  is_active: boolean;
  loan_id?: string | null;
  authorization_notes?: string | null;
  created_at?: string;
  staff?: { id: string; full_name: string; email: string; department: string } | null;
}

export interface HrStaffLoan {
  id: string;
  loan_number: string;
  staff_id: string;
  loan_type: "staff_loan" | "salary_advance";
  requested_amount: number;
  approved_amount?: number | null;
  tenure_months: number;
  monthly_installment?: number | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "disbursed" | "repaying" | "settled" | "cancelled";
  outstanding_balance: number;
  total_repaid: number;
  repayment_start_date?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  reviewer_comment?: string | null;
  disbursed_by?: string | null;
  disbursed_at?: string | null;
  disbursement_reference?: string | null;
  disbursement_method?: string | null;
  finance_expense_id?: string | null;
  settled_at?: string | null;
  created_at: string;
  staff?: { id: string; full_name: string; email: string; role: string; department: string } | null;
  reviewer?: { id: string; full_name: string } | null;
  disburser?: { id: string; full_name: string } | null;
}

export interface HrLoanRepayment {
  id: string;
  loan_id: string;
  staff_id: string;
  repayment_date: string;
  amount: number;
  source: "payroll" | "manual_early_repayment" | "full_settlement";
  payroll_run_id?: string | null;
  payment_reference?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface HrStaffBenefit {
  id: string;
  staff_id: string;
  category: "bonus" | "welfare_allowance" | "reimbursement" | "medical_benefit" | "commission" | "other_benefit";
  title: string;
  description?: string | null;
  amount: number;
  currency: string;
  is_recurring: boolean;
  effective_date: string;
  eligibility_notes?: string | null;
  receipt_reference?: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  payment_status: "unpaid" | "scheduled_in_payroll" | "paid";
  requested_by: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  reviewer_comment?: string | null;
  paid_by?: string | null;
  paid_at?: string | null;
  payment_reference?: string | null;
  payment_method?: string | null;
  payroll_run_id?: string | null;
  finance_expense_id?: string | null;
  created_at: string;
  staff?: { id: string; full_name: string; email: string; role: string; department: string } | null;
}

export interface HrPayrollRun {
  id: string;
  period_year: number;
  period_month: number;
  period_label: string;
  title: string;
  currency: string;
  status: "draft" | "in_review" | "approved" | "paid" | "cancelled";
  payment_status: "unpaid" | "paid";
  pay_date?: string | null;
  employee_count: number;
  total_gross: number;
  total_allowances: number;
  total_bonuses: number;
  total_statutory_deductions: number;
  total_voluntary_deductions: number;
  total_loan_deductions: number;
  total_other_deductions: number;
  total_deductions: number;
  total_net_pay: number;
  total_employer_contributions: number;
  rules_snapshot: any[];
  notes?: string | null;
  prepared_by: string;
  submitted_by?: string | null;
  submitted_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  approval_notes?: string | null;
  paid_by?: string | null;
  paid_at?: string | null;
  payment_reference?: string | null;
  payment_method?: string | null;
  payment_notes?: string | null;
  projected_expense_id?: string | null;
  finance_expense_id?: string | null;
  created_at: string;
  preparer?: { id: string; full_name: string } | null;
  approver?: { id: string; full_name: string } | null;
  payer?: { id: string; full_name: string } | null;
}

export interface HrPayrollItem {
  id: string;
  payroll_run_id: string;
  staff_id: string;
  compensation_id?: string | null;
  is_included: boolean;
  exclusion_reason?: string | null;
  basic_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  other_allowances_total: number;
  allowances_breakdown: AllowanceLineItem[];
  bonuses_total: number;
  commissions_total: number;
  benefits_total: number;
  gross_pay: number;
  statutory_deductions_total: number;
  voluntary_deductions_total: number;
  loan_deductions_total: number;
  other_deductions_total: number;
  total_deductions: number;
  deductions_breakdown: DeductionLineItem[];
  employer_contributions_total: number;
  employer_contributions_breakdown: EmployerContributionItem[];
  net_pay: number;
  payment_status: "unpaid" | "paid";
  payment_reference?: string | null;
  paid_at?: string | null;
  notes?: string | null;
  staff?: { id: string; full_name: string; email: string; department: string; job_title?: string | null } | null;
}

export interface HrPayslip {
  id: string;
  payslip_number: string;
  payroll_run_id: string;
  payroll_item_id: string;
  staff_id: string;
  period_year: number;
  period_month: number;
  period_label: string;
  employee_name: string;
  employee_email: string;
  department?: string | null;
  job_title?: string | null;
  currency: string;
  basic_salary: number;
  allowances_total: number;
  allowances_breakdown: AllowanceLineItem[];
  bonuses_total: number;
  gross_pay: number;
  deductions_total: number;
  deductions_breakdown: DeductionLineItem[];
  net_pay: number;
  payment_status: "unpaid" | "paid";
  payment_reference?: string | null;
  payment_method?: string | null;
  issued_at: string;
  paid_at?: string | null;
}

export function roundMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatNgn(amount: number | null | undefined, currency = "NGN"): string {
  const safe = Number(amount || 0);
  const symbol = currency === "NGN" ? "₦" : `${currency} `;
  return `${symbol}${safe.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function isDateWithinRange(targetDate: string, effectiveFrom: string, effectiveTo?: string | null): boolean {
  if (!targetDate) return true;
  if (effectiveFrom && targetDate < effectiveFrom) return false;
  if (effectiveTo && targetDate > effectiveTo) return false;
  return true;
}

function resolveContributionBase(
  baseType: string,
  basic: number,
  housing: number,
  transport: number,
  gross: number
): number {
  const normalized = (baseType || "basic").toLowerCase();
  if (normalized === "bht") return Math.max(0, basic + housing + transport);
  if (normalized === "gross") return Math.max(0, gross);
  return Math.max(0, basic);
}

/**
 * Evaluates active configurable Nigerian payroll rules for a single employee's monthly earnings.
 * Strictly reads rates/bands from `rules` — never injects unverified hardcoded percentages.
 */
export function evaluateConfigurablePayrollRules(params: {
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  grossPay: number;
  periodDate: string; // YYYY-MM-DD (e.g. '2026-12-01')
  rules: HrPayrollRule[];
}): {
  statutoryDeductions: DeductionLineItem[];
  employerContributions: EmployerContributionItem[];
  totalStatutoryDeductions: number;
  totalEmployerContributions: number;
} {
  const activeRules = (params.rules || []).filter(
    (r) => r.is_active && isDateWithinRange(params.periodDate, r.effective_from, r.effective_to)
  );

  const statutoryDeductions: DeductionLineItem[] = [];
  const employerContributions: EmployerContributionItem[] = [];

  // Pass 1: Non-PAYE statutory contributions (Pension, NHF, NHIS, NSITF, etc.)
  // Tax-exempt employee statutory deductions (e.g., Pension, NHF, NHIS) reduce taxable income before PAYE.
  let monthlyTaxExemptStatutory = 0;

  for (const rule of activeRules) {
    if (rule.rule_category === "paye_tax") continue;
    const cfg = rule.config_json || {};
    const base = resolveContributionBase(
      cfg.calculation_base || "basic",
      params.basicSalary,
      params.housingAllowance,
      params.transportAllowance,
      params.grossPay
    );

    const minThreshold = Number(cfg.minimum_monthly_basic_threshold || 0);
    if (minThreshold > 0 && params.basicSalary < minThreshold) {
      continue;
    }

    const empRate = Math.max(0, Number(cfg.employee_rate_percent || 0));
    const erRate = Math.max(0, Number(cfg.employer_rate_percent || 0));

    if ((rule.applies_to === "employee_deduction" || rule.applies_to === "both") && empRate > 0) {
      const empAmt = roundMoney((base * empRate) / 100);
      if (empAmt > 0) {
        statutoryDeductions.push({
          name: `${rule.rule_name} (${empRate}%)`,
          type: "statutory",
          amount: empAmt,
          rule_code: rule.rule_code,
        });
        if (["pension", "nhf", "nhis"].includes(rule.rule_category)) {
          monthlyTaxExemptStatutory += empAmt;
        }
      }
    }

    if ((rule.applies_to === "employer_contribution" || rule.applies_to === "both") && erRate > 0) {
      const erAmt = roundMoney((base * erRate) / 100);
      if (erAmt > 0) {
        employerContributions.push({
          name: `${rule.rule_name} — Employer (${erRate}%)`,
          rule_code: rule.rule_code,
          amount: erAmt,
        });
      }
    }
  }

  // Pass 2: Configurable Progressive PAYE Income Tax
  const payeRule = activeRules.find((r) => r.rule_category === "paye_tax");
  if (payeRule) {
    const cfg = payeRule.config_json || {};
    const bands: ProgressiveTaxBand[] = Array.isArray(cfg.bands) ? cfg.bands : [];
    const annualGross = params.grossPay * 12;
    const annualExemptStatutory = monthlyTaxExemptStatutory * 12;
    const annualFixedAllowance = Math.max(0, Number(cfg.annual_tax_free_allowance || 0));

    let annualRelief = annualExemptStatutory + annualFixedAllowance;
    if (cfg.enable_cra === true) {
      const craFixed = Math.max(0, Number(cfg.cra_fixed || 0));
      const craPctGross = Math.max(0, Number(cfg.cra_percent_of_gross || 0));
      const craAddPct = Math.max(0, Number(cfg.cra_additional_percent || 0));
      const grossAfterExempt = Math.max(0, annualGross - annualExemptStatutory);
      const craBase = Math.max(craFixed, (annualGross * craPctGross) / 100);
      annualRelief += craBase + (grossAfterExempt * craAddPct) / 100;
    }

    let remainingTaxable = Math.max(0, annualGross - annualRelief);
    let annualTax = 0;

    for (const band of bands) {
      if (remainingTaxable <= 0) break;
      const rate = Math.max(0, Number(band.rate_percent || 0));
      const width = band.band_width_annual != null && Number(band.band_width_annual) > 0
        ? Number(band.band_width_annual)
        : remainingTaxable;
      const taxableSlice = Math.min(remainingTaxable, width);
      annualTax += (taxableSlice * rate) / 100;
      remainingTaxable -= taxableSlice;
    }

    const minTaxPct = Math.max(0, Number(cfg.minimum_tax_percent || 0));
    if (minTaxPct > 0 && annualGross > 0) {
      const minAnnualTax = (annualGross * minTaxPct) / 100;
      annualTax = Math.max(annualTax, minAnnualTax);
    }

    const monthlyPaye = roundMoney(annualTax / 12);
    if (monthlyPaye > 0) {
      statutoryDeductions.push({
        name: payeRule.rule_name,
        type: "statutory",
        amount: monthlyPaye,
        rule_code: payeRule.rule_code,
      });
    }
  }

  return {
    statutoryDeductions,
    employerContributions,
    totalStatutoryDeductions: roundMoney(statutoryDeductions.reduce((s, d) => s + d.amount, 0)),
    totalEmployerContributions: roundMoney(employerContributions.reduce((s, c) => s + c.amount, 0)),
  };
}

/**
 * Computes a complete, itemized monthly payroll line for one employee.
 */
export function computeEmployeePayrollLine(params: {
  compensation: HrEmployeeCompensation;
  periodDate: string; // YYYY-MM-01
  rules: HrPayrollRule[];
  staffDeductions: HrStaffDeduction[];
  activeLoans: HrStaffLoan[];
  bonusesTotal?: number;
  commissionsTotal?: number;
  benefitsTotal?: number;
  isIncluded?: boolean;
  exclusionReason?: string | null;
}) {
  const { compensation, periodDate } = params;
  const basic = roundMoney(Number(compensation.basic_salary || 0));
  const housing = roundMoney(Number(compensation.housing_allowance || 0));
  const transport = roundMoney(Number(compensation.transport_allowance || 0));
  const otherAllowancesArr: AllowanceLineItem[] = Array.isArray(compensation.other_allowances)
    ? compensation.other_allowances
        .filter((a) => a && Number(a.amount || 0) > 0)
        .map((a) => ({ name: String(a.name || "Allowance"), amount: roundMoney(Number(a.amount || 0)), taxable: a.taxable !== false }))
    : [];
  const otherAllowancesTotal = roundMoney(otherAllowancesArr.reduce((s, a) => s + a.amount, 0));

  const allowancesBreakdown: AllowanceLineItem[] = [];
  if (housing > 0) allowancesBreakdown.push({ name: "Housing Allowance", amount: housing, taxable: true });
  if (transport > 0) allowancesBreakdown.push({ name: "Transport Allowance", amount: transport, taxable: true });
  allowancesBreakdown.push(...otherAllowancesArr);

  const bonusesTotal = roundMoney(Number(params.bonusesTotal || 0));
  const commissionsTotal = roundMoney(Number(params.commissionsTotal || 0));
  const benefitsTotal = roundMoney(Number(params.benefitsTotal || 0));

  const grossPay = roundMoney(
    basic + housing + transport + otherAllowancesTotal + bonusesTotal + commissionsTotal + benefitsTotal
  );

  // 1. Configurable Nigerian statutory deductions
  const statutory = evaluateConfigurablePayrollRules({
    basicSalary: basic,
    housingAllowance: housing,
    transportAllowance: transport,
    grossPay,
    periodDate,
    rules: params.rules,
  });

  const deductionsBreakdown: DeductionLineItem[] = [...statutory.statutoryDeductions];
  let voluntaryTotal = 0;
  let otherTotal = 0;
  let statutoryExtraTotal = 0;
  let loanTotal = 0;

  // 2. Employee-specific deductions active in this period
  const applicableDeductions = (params.staffDeductions || []).filter(
    (d) =>
      d.staff_id === compensation.staff_id &&
      d.is_active &&
      d.deduction_type !== "loan_repayment" &&
      isDateWithinRange(periodDate, d.effective_from, d.effective_to)
  );

  for (const ded of applicableDeductions) {
    let amt = 0;
    if (ded.calculation_mode === "fixed_amount") {
      amt = roundMoney(Number(ded.amount || 0));
    } else if (ded.calculation_mode === "percentage_of_basic") {
      amt = roundMoney((basic * Number(ded.percentage_rate || 0)) / 100);
    } else if (ded.calculation_mode === "percentage_of_gross") {
      amt = roundMoney((grossPay * Number(ded.percentage_rate || 0)) / 100);
    }
    if (amt <= 0) continue;

    deductionsBreakdown.push({
      name: ded.name,
      type: ded.deduction_type,
      amount: amt,
      deduction_id: ded.id,
    });

    if (ded.deduction_type === "statutory") statutoryExtraTotal += amt;
    else if (ded.deduction_type === "voluntary") voluntaryTotal += amt;
    else otherTotal += amt;
  }

  // 3. Active repaying staff loans & salary advances due in this period
  const dueLoans = (params.activeLoans || []).filter(
    (l) =>
      l.staff_id === compensation.staff_id &&
      (l.status === "repaying" || l.status === "disbursed") &&
      Number(l.outstanding_balance || 0) > 0 &&
      (!l.repayment_start_date || periodDate >= l.repayment_start_date.slice(0, 7) + "-01")
  );

  for (const loan of dueLoans) {
    const installment = Number(loan.monthly_installment || 0);
    const balance = Number(loan.outstanding_balance || 0);
    const amt = roundMoney(Math.min(balance, installment > 0 ? installment : balance));
    if (amt <= 0) continue;

    deductionsBreakdown.push({
      name: `${loan.loan_type === "salary_advance" ? "Salary Advance" : "Staff Loan"} Repayment (${loan.loan_number})`,
      type: "loan_repayment",
      amount: amt,
      loan_id: loan.id,
    });
    loanTotal += amt;
  }

  const statutoryTotal = roundMoney(statutory.totalStatutoryDeductions + statutoryExtraTotal);
  voluntaryTotal = roundMoney(voluntaryTotal);
  loanTotal = roundMoney(loanTotal);
  otherTotal = roundMoney(otherTotal);

  const totalDeductions = roundMoney(statutoryTotal + voluntaryTotal + loanTotal + otherTotal);
  const netPay = roundMoney(Math.max(0, grossPay - totalDeductions));
  const exceedsGross = totalDeductions > grossPay;

  return {
    staff_id: compensation.staff_id,
    compensation_id: compensation.id,
    is_included: params.isIncluded !== false,
    exclusion_reason: params.exclusionReason || null,
    basic_salary: basic,
    housing_allowance: housing,
    transport_allowance: transport,
    other_allowances_total: otherAllowancesTotal,
    allowances_breakdown: allowancesBreakdown,
    bonuses_total: bonusesTotal,
    commissions_total: commissionsTotal,
    benefits_total: benefitsTotal,
    gross_pay: grossPay,
    statutory_deductions_total: statutoryTotal,
    voluntary_deductions_total: voluntaryTotal,
    loan_deductions_total: loanTotal,
    other_deductions_total: otherTotal,
    total_deductions: totalDeductions,
    deductions_breakdown: deductionsBreakdown,
    employer_contributions_total: statutory.totalEmployerContributions,
    employer_contributions_breakdown: statutory.employerContributions,
    net_pay: netPay,
    exceedsGross,
  };
}

/**
 * Aggregates HR Financial Management Report metrics strictly from persisted database records.
 */
export function buildHrFinancialSummary(params: {
  payrollRuns: HrPayrollRun[];
  compensations: HrEmployeeCompensation[];
  loans: HrStaffLoan[];
  benefits: HrStaffBenefit[];
  deductions: HrStaffDeduction[];
}) {
  const nonCancelledRuns = (params.payrollRuns || []).filter((r) => r.status !== "cancelled");
  const paidRuns = nonCancelledRuns.filter((r) => r.status === "paid");
  const approvedUnpaidRuns = nonCancelledRuns.filter((r) => r.status === "approved" && r.payment_status !== "paid");
  const pendingReviewRuns = nonCancelledRuns.filter((r) => r.status === "draft" || r.status === "in_review");

  const currentComps = (params.compensations || []).filter((c) => c.is_current);
  const activeMonthlyPayrollCommitment = roundMoney(
    currentComps.reduce((s, c) => s + Number(c.monthly_gross || 0), 0)
  );

  const totalPaidGross = roundMoney(paidRuns.reduce((s, r) => s + Number(r.total_gross || 0), 0));
  const totalPaidNet = roundMoney(paidRuns.reduce((s, r) => s + Number(r.total_net_pay || 0), 0));
  const totalPaidDeductions = roundMoney(paidRuns.reduce((s, r) => s + Number(r.total_deductions || 0), 0));
  const totalPaidAllowances = roundMoney(paidRuns.reduce((s, r) => s + Number(r.total_allowances || 0), 0));
  const totalPaidEmployerContrib = roundMoney(
    paidRuns.reduce((s, r) => s + Number(r.total_employer_contributions || 0), 0)
  );
  const totalStatutoryDeductions = roundMoney(
    paidRuns.reduce((s, r) => s + Number(r.total_statutory_deductions || 0), 0)
  );
  const totalVoluntaryDeductions = roundMoney(
    paidRuns.reduce((s, r) => s + Number(r.total_voluntary_deductions || 0), 0)
  );
  const totalLoanPayrollDeductions = roundMoney(
    paidRuns.reduce((s, r) => s + Number(r.total_loan_deductions || 0), 0)
  );

  const directPaidBenefits = (params.benefits || []).filter(
    (b) => b.payment_status === "paid" && Boolean(b.finance_expense_id)
  );
  const totalDirectPaidBenefits = roundMoney(
    directPaidBenefits.reduce((s, b) => s + Number(b.amount || 0), 0)
  );

  const totalStaffCostPaid = roundMoney(totalPaidGross + totalPaidEmployerContrib + totalDirectPaidBenefits);

  const activeLoans = (params.loans || []).filter(
    (l) => l.status === "repaying" || l.status === "disbursed"
  );
  const outstandingStaffLoansTotal = roundMoney(
    activeLoans.reduce((s, l) => s + Number(l.outstanding_balance || 0), 0)
  );
  const pendingLoansCount = (params.loans || []).filter((l) => l.status === "pending").length;
  const approvedAwaitingDisbursementLoans = (params.loans || []).filter((l) => l.status === "approved");

  const pendingBenefitsCount = (params.benefits || []).filter((b) => b.status === "pending").length;
  const approvedUnpaidBenefits = (params.benefits || []).filter(
    (b) => b.status === "approved" && b.payment_status === "unpaid"
  );

  const approvedUnpaidPayrollTotal = roundMoney(
    approvedUnpaidRuns.reduce((s, r) => s + Number(r.total_net_pay || 0), 0)
  );

  return {
    activeMonthlyPayrollCommitment,
    staffWithCompensationCount: currentComps.length,
    totalPaidRuns: paidRuns.length,
    totalPaidGross,
    totalPaidNet,
    totalPaidAllowances,
    totalPaidDeductions,
    totalStatutoryDeductions,
    totalVoluntaryDeductions,
    totalLoanPayrollDeductions,
    totalPaidEmployerContrib,
    totalDirectPaidBenefits,
    totalStaffCostPaid,
    approvedUnpaidRunsCount: approvedUnpaidRuns.length,
    approvedUnpaidPayrollTotal,
    pendingReviewRunsCount: pendingReviewRuns.length,
    activeLoansCount: activeLoans.length,
    outstandingStaffLoansTotal,
    pendingLoansCount,
    approvedAwaitingDisbursementLoansCount: approvedAwaitingDisbursementLoans.length,
    pendingBenefitsCount,
    approvedUnpaidBenefitsCount: approvedUnpaidBenefits.length,
    activeDeductionsCount: (params.deductions || []).filter((d) => d.is_active).length,
  };
}

export type HrFinancialSummary = ReturnType<typeof buildHrFinancialSummary>;
