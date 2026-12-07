import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Gift,
  HeartHandshake,
  History,
  Lock,
  MinusCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import type { StaffProfile } from "../../auth/AuthContext";
import { getRoleTitle, normalizeStaffRole } from "../../auth/roleConfig";
import {
  evaluateFinancialRequestDecisionEligibility,
  getHrPermissions,
  type HrManagementTab,
} from "../../lib/hrPermissions";
import {
  buildHrFinancialSummary,
  formatNgn,
  roundMoney,
  type HrEmployeeCompensation,
  type HrPayrollRule,
  type HrPayrollRun,
  type HrStaffBenefit,
  type HrStaffLoan,
} from "../../lib/hrFinanceEngine";
import {
  approvePayrollRun,
  cancelPayrollRun,
  confirmBenefitPayment,
  confirmPayrollPayment,
  createDraftPayrollRun,
  createSalaryStructure,
  createStaffDeduction,
  decideStaffBenefit,
  decideStaffLoan,
  disburseStaffLoan,
  fetchHrFinanceData,
  recordLoanRepayment,
  submitPayrollRunForReview,
  submitStaffBenefitOrClaim,
  togglePayrollItemInclusion,
  toggleStaffDeductionActive,
  updatePayrollRule,
  upsertEmployeeCompensation,
  type HrFinanceWorkspaceBundle,
} from "../../lib/hrFinanceService";
import { downloadPayslipPdf } from "../../lib/hrPayslipPdf";
import { HrSessionExpiredError, isAuthSessionError } from "../../lib/hrService";
import { HrFinancialOverviewView } from "./HrFinancialOverviewView";
import { HrFinancialReportsView } from "./HrFinancialReportsView";

interface Props {
  profile: StaffProfile;
  staffList: StaffProfile[];
  activeTab: HrManagementTab;
  onNavigateTab?: (tab: HrManagementTab) => void;
  onSessionExpired: () => void;
}

const STATUS_BADGE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200",
  in_review: "bg-amber-50 text-amber-800 border-amber-200",
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-blue-50 text-blue-800 border-blue-200",
  unpaid: "bg-amber-50 text-amber-800 border-amber-200",
  scheduled_in_payroll: "bg-indigo-50 text-indigo-800 border-indigo-200",
  disbursed: "bg-purple-50 text-purple-800 border-purple-200",
  repaying: "bg-indigo-50 text-indigo-800 border-indigo-200",
  paid: "bg-emerald-50 text-emerald-800 border-emerald-200",
  settled: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  cancelled: "bg-slate-100 text-slate-500 border-slate-200",
};

export function HrFinancialManagementPanel({
  profile,
  staffList,
  activeTab,
  onNavigateTab,
  onSessionExpired,
}: Props) {
  const perms = useMemo(() => getHrPermissions(profile.role), [profile.role]);
  const [bundle, setBundle] = useState<HrFinanceWorkspaceBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  // Search, filter & UX state across all HR Financial sections
  const [compSearch, setCompSearch] = useState("");
  const [compDeptFilter, setCompDeptFilter] = useState("all");
  const [compSort, setCompSort] = useState<"name" | "gross_desc" | "effective_desc">("name");
  const [payrollStatusFilter, setPayrollStatusFilter] = useState("all");
  const [payrollItemSearch, setPayrollItemSearch] = useState("");
  const [benefitSearch, setBenefitSearch] = useState("");
  const [benefitCatFilter, setBenefitCatFilter] = useState("all");
  const [benefitStatusFilter, setBenefitStatusFilter] = useState("all");
  const [loanSearch, setLoanSearch] = useState("");
  const [loanStatusFilter, setLoanStatusFilter] = useState("all");
  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);
  const [dedSearch, setDedSearch] = useState("");
  const [dedTypeFilter, setDedTypeFilter] = useState("all");
  const [dedScheduleFilter, setDedScheduleFilter] = useState("all");
  const [dedStatusFilter, setDedStatusFilter] = useState("all");

  // Consequential action confirmation dialog
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "primary" | "danger" | "amber";
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Sub-views & modals
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [showCompModal, setShowCompModal] = useState(false);
  const [showStructModal, setShowStructModal] = useState(false);
  const [showRunModal, setShowRunModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [editingRule, setEditingRule] = useState<HrPayrollRule | null>(null);
  const [ruleConfigText, setRuleConfigText] = useState("");
  const [ruleActive, setRuleActive] = useState(false);
  const [ruleEffective, setRuleEffective] = useState(new Date().toISOString().slice(0, 10));
  const [ruleRefText, setRuleRefText] = useState("");

  const [payRunModal, setPayRunModal] = useState<HrPayrollRun | null>(null);
  const [payForm, setPayForm] = useState({
    reference: "",
    method: "bank_transfer",
    date: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const [showBenefitModal, setShowBenefitModal] = useState(false);
  const [benefitForm, setBenefitForm] = useState({
    staff_id: "",
    category: "bonus" as HrStaffBenefit["category"],
    title: "",
    description: "",
    amount: "",
    effective_date: new Date().toISOString().slice(0, 10),
    eligibility_notes: "",
    receipt_reference: "",
  });
  const [payBenefitModal, setPayBenefitModal] = useState<HrStaffBenefit | null>(null);
  const [benefitPayForm, setBenefitPayForm] = useState({
    reference: "",
    method: "bank_transfer",
    date: new Date().toISOString().slice(0, 10),
  });

  const [decideLoanModal, setDecideLoanModal] = useState<HrStaffLoan | null>(null);
  const [loanDecideForm, setLoanDecideForm] = useState({
    decision: "approved" as "approved" | "rejected",
    approved_amount: "",
    tenure_months: "6",
    repayment_start_date: new Date().toISOString().slice(0, 10),
    comment: "",
  });
  const [disburseLoanModal, setDisburseLoanModal] = useState<HrStaffLoan | null>(null);
  const [disburseForm, setDisburseForm] = useState({
    reference: "",
    method: "bank_transfer",
    date: new Date().toISOString().slice(0, 10),
  });
  const [repayLoanModal, setRepayLoanModal] = useState<HrStaffLoan | null>(null);
  const [repayForm, setRepayForm] = useState({
    amount: "",
    source: "manual_early_repayment" as "manual_early_repayment" | "full_settlement",
    date: new Date().toISOString().slice(0, 10),
    reference: "",
    notes: "",
  });

  const [showDeductionModal, setShowDeductionModal] = useState(false);
  const [dedForm, setDedForm] = useState({
    staff_id: "",
    deduction_type: "voluntary" as "statutory" | "voluntary" | "other_authorized",
    name: "",
    calculation_mode: "fixed_amount" as "fixed_amount" | "percentage_of_basic" | "percentage_of_gross",
    amount: "",
    percentage_rate: "",
    schedule_type: "recurring_monthly" as "recurring_monthly" | "one_time",
    effective_from: new Date().toISOString().slice(0, 10),
    effective_to: "",
    authorization_notes: "",
  });

  const [compForm, setCompForm] = useState({
    staff_id: "",
    structure_id: "",
    basic_salary: "",
    housing_allowance: "0",
    transport_allowance: "0",
    other_allowance_name: "",
    other_allowance_amount: "0",
    bonus_eligible: true,
    commission_eligible: false,
    effective_from: new Date().toISOString().slice(0, 10),
    bank_name: "",
    account_number_masked: "",
    change_reason: "",
  });

  const [structForm, setStructForm] = useState({
    code: "",
    name: "",
    description: "",
    default_basic_salary: "",
    default_housing_allowance: "0",
    default_transport_allowance: "0",
  });

  const now = new Date();
  const [runForm, setRunForm] = useState({
    period_year: String(now.getFullYear()),
    period_month: String(now.getMonth() + 1),
    title: "",
    pay_date: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadFinanceData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const data = await fetchHrFinanceData(profile, "management");
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setBundle(data);
      if (data.payrollRuns.length > 0 && !selectedRunId) {
        setSelectedRunId(data.payrollRuns[0].id);
      }
    } catch (err: any) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (err instanceof HrSessionExpiredError || isAuthSessionError(err)) {
        onSessionExpired();
        return;
      }
      setError(err?.message || "Failed to load HR financial records.");
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [profile, onSessionExpired, selectedRunId]);

  useEffect(() => {
    loadFinanceData();
  }, [loadFinanceData]);

  const summary = useMemo(() => {
    if (!bundle) return null;
    return buildHrFinancialSummary({
      payrollRuns: bundle.payrollRuns,
      compensations: bundle.compensations,
      loans: bundle.loans,
      benefits: bundle.benefits,
      deductions: bundle.deductions,
    });
  }, [bundle]);

  const activeComps = useMemo(
    () => (bundle?.compensations || []).filter((c) => c.is_current),
    [bundle?.compensations]
  );

  const selectedRun = useMemo(() => {
    if (!bundle?.payrollRuns.length) return null;
    return bundle.payrollRuns.find((r) => r.id === selectedRunId) || bundle.payrollRuns[0];
  }, [bundle?.payrollRuns, selectedRunId]);

  const selectedRunItems = useMemo(() => {
    if (!selectedRun || !bundle) return [];
    return bundle.payrollItems.filter((i) => i.payroll_run_id === selectedRun.id);
  }, [selectedRun, bundle]);

  const selectedRunPayslips = useMemo(() => {
    if (!selectedRun || !bundle) return [];
    return bundle.payslips.filter((p) => p.payroll_run_id === selectedRun.id);
  }, [selectedRun, bundle]);

  const compDepartments = useMemo(() => {
    const set = new Set<string>();
    activeComps.forEach((c) => {
      if (c.staff?.department) set.add(c.staff.department);
    });
    return Array.from(set).sort();
  }, [activeComps]);

  const filteredActiveComps = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    const list = activeComps.filter((c) => {
      const matchesSearch =
        !q ||
        (c.staff?.full_name || "").toLowerCase().includes(q) ||
        (c.staff?.department || "").toLowerCase().includes(q) ||
        (c.structure?.code || "").toLowerCase().includes(q) ||
        (c.structure?.name || "").toLowerCase().includes(q);
      const matchesDept = compDeptFilter === "all" || c.staff?.department === compDeptFilter;
      return matchesSearch && matchesDept;
    });
    return [...list].sort((a, b) => {
      if (compSort === "gross_desc") return Number(b.monthly_gross) - Number(a.monthly_gross);
      if (compSort === "effective_desc") return (b.effective_from || "").localeCompare(a.effective_from || "");
      return (a.staff?.full_name || "").localeCompare(b.staff?.full_name || "");
    });
  }, [activeComps, compSearch, compDeptFilter, compSort]);

  const activeStaffWithoutComp = useMemo(() => {
    const compIds = new Set(activeComps.map((c) => c.staff_id));
    return staffList.filter((s) => s.is_active && !compIds.has(s.id));
  }, [activeComps, staffList]);

  const filteredPayrollRuns = useMemo(() => {
    const runs = bundle?.payrollRuns || [];
    if (payrollStatusFilter === "all") return runs;
    return runs.filter((r) => r.status === payrollStatusFilter);
  }, [bundle?.payrollRuns, payrollStatusFilter]);

  const filteredRunItems = useMemo(() => {
    const q = payrollItemSearch.trim().toLowerCase();
    if (!q) return selectedRunItems;
    return selectedRunItems.filter(
      (i) =>
        (i.staff?.full_name || "").toLowerCase().includes(q) ||
        (i.staff?.department || "").toLowerCase().includes(q)
    );
  }, [selectedRunItems, payrollItemSearch]);

  const filteredBenefits = useMemo(() => {
    const q = benefitSearch.trim().toLowerCase();
    return (bundle?.benefits || []).filter((b) => {
      const matchesQ =
        !q ||
        (b.staff?.full_name || "").toLowerCase().includes(q) ||
        (b.title || "").toLowerCase().includes(q) ||
        (b.receipt_reference || "").toLowerCase().includes(q);
      const matchesCat = benefitCatFilter === "all" || b.category === benefitCatFilter;
      const matchesStatus = benefitStatusFilter === "all" || b.status === benefitStatusFilter;
      return matchesQ && matchesCat && matchesStatus;
    });
  }, [bundle?.benefits, benefitSearch, benefitCatFilter, benefitStatusFilter]);

  const filteredLoans = useMemo(() => {
    const q = loanSearch.trim().toLowerCase();
    return (bundle?.loans || []).filter((l) => {
      const matchesQ =
        !q ||
        (l.loan_number || "").toLowerCase().includes(q) ||
        (l.staff?.full_name || "").toLowerCase().includes(q) ||
        (l.reason || "").toLowerCase().includes(q);
      const matchesStatus = loanStatusFilter === "all" || l.status === loanStatusFilter;
      return matchesQ && matchesStatus;
    });
  }, [bundle?.loans, loanSearch, loanStatusFilter]);

  const isLoanOverdue = useCallback(
    (loan: HrStaffLoan): boolean => {
      if (!["disbursed", "repaying"].includes(loan.status)) return false;
      if (Number(loan.outstanding_balance || 0) <= 0) return false;
      const todayIso = new Date().toISOString().slice(0, 10);
      if (!loan.repayment_start_date || loan.repayment_start_date > todayIso) return false;
      const thirtyFiveDaysAgo = new Date(Date.now() - 35 * 86400 * 1000).toISOString().slice(0, 10);
      const repayments = (bundle?.loanRepayments || []).filter((r) => r.loan_id === loan.id);
      if (repayments.length === 0) return loan.repayment_start_date <= thirtyFiveDaysAgo;
      const latest = repayments.reduce((m, r) => (r.repayment_date > m ? r.repayment_date : m), "");
      return latest < thirtyFiveDaysAgo;
    },
    [bundle?.loanRepayments]
  );

  const filteredDeductions = useMemo(() => {
    const q = dedSearch.trim().toLowerCase();
    return (bundle?.deductions || []).filter((d) => {
      const matchesQ =
        !q ||
        (d.staff?.full_name || "").toLowerCase().includes(q) ||
        (d.name || "").toLowerCase().includes(q);
      const matchesType = dedTypeFilter === "all" || d.deduction_type === dedTypeFilter;
      const matchesSched = dedScheduleFilter === "all" || d.schedule_type === dedScheduleFilter;
      const matchesStatus =
        dedStatusFilter === "all" ||
        (dedStatusFilter === "active" && d.is_active) ||
        (dedStatusFilter === "inactive" && !d.is_active);
      return matchesQ && matchesType && matchesSched && matchesStatus;
    });
  }, [bundle?.deductions, dedSearch, dedTypeFilter, dedScheduleFilter, dedStatusFilter]);

  const clearAlerts = () => {
    setError("");
    setSuccess("");
  };

  // ============================================================================
  // ACTION HANDLERS
  // ============================================================================

  const handleSaveStructure = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      await createSalaryStructure(profile, {
        code: structForm.code,
        name: structForm.name,
        description: structForm.description,
        default_basic_salary: Number(structForm.default_basic_salary || 0),
        default_housing_allowance: Number(structForm.default_housing_allowance || 0),
        default_transport_allowance: Number(structForm.default_transport_allowance || 0),
      });
      setSuccess(`Salary structure "${structForm.code.toUpperCase()}" created.`);
      setShowStructModal(false);
      setStructForm({
        code: "",
        name: "",
        description: "",
        default_basic_salary: "",
        default_housing_allowance: "0",
        default_transport_allowance: "0",
      });
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to save salary structure.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveComp = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      const otherAllowances =
        compForm.other_allowance_name.trim() && Number(compForm.other_allowance_amount || 0) > 0
          ? [{ name: compForm.other_allowance_name.trim(), amount: Number(compForm.other_allowance_amount), taxable: true }]
          : [];
      await upsertEmployeeCompensation({
        staff_id: compForm.staff_id,
        structure_id: compForm.structure_id || null,
        basic_salary: Number(compForm.basic_salary || 0),
        housing_allowance: Number(compForm.housing_allowance || 0),
        transport_allowance: Number(compForm.transport_allowance || 0),
        other_allowances: otherAllowances,
        bonus_eligible: compForm.bonus_eligible,
        commission_eligible: compForm.commission_eligible,
        effective_from: compForm.effective_from,
        bank_name: compForm.bank_name,
        account_number_masked: compForm.account_number_masked,
        change_reason: compForm.change_reason,
      });
      setSuccess("Employee compensation saved with effective-dated history preserved.");
      setShowCompModal(false);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to save employee compensation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePayrollRun = async (e: FormEvent) => {
    e.preventDefault();
    if (!bundle) return;
    clearAlerts();
    setSubmitting(true);
    try {
      const created = await createDraftPayrollRun(profile, {
        period_year: Number(runForm.period_year),
        period_month: Number(runForm.period_month),
        title: runForm.title,
        pay_date: runForm.pay_date,
        notes: runForm.notes,
        compensations: bundle.compensations,
        rules: bundle.rules,
        deductions: bundle.deductions,
        loans: bundle.loans,
        approvedUnpaidBenefits: bundle.benefits,
      });
      setSelectedRunId(created.id);
      setSuccess(`Draft payroll run ${created.period_label} generated. Review lines and submit for approval.`);
      setShowRunModal(false);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to create draft payroll run.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRun = async (run: HrPayrollRun) => {
    clearAlerts();
    setSubmitting(true);
    try {
      await submitPayrollRunForReview(run.id);
      setSuccess(`Payroll ${run.period_label} submitted for Managing Director (Super Admin) approval.`);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to submit payroll run.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRun = async (run: HrPayrollRun) => {
    clearAlerts();
    setSubmitting(true);
    try {
      await approvePayrollRun(run.id, "Approved via ABLEBIZ HR Financial Management");
      setSuccess(
        `Payroll ${run.period_label} APPROVED (Status: Unpaid). Payslips issued and confirmed salary liability posted to Finance Cash Flow Forecast. Finance must separately confirm payment.`
      );
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to approve payroll run.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRunPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payRunModal) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await confirmPayrollPayment({
        runId: payRunModal.id,
        paymentReference: payForm.reference,
        paymentMethod: payForm.method,
        paymentDate: payForm.date,
        paymentNotes: payForm.notes,
      });
      setSuccess(
        `Payroll ${payRunModal.period_label} confirmed PAID (Ref: ${payForm.reference}). Single Finance expense entry posted, payslips updated to PAID, and payroll loan repayments applied.`
      );
      setPayRunModal(null);
      setPayForm({ reference: "", method: "bank_transfer", date: new Date().toISOString().slice(0, 10), notes: "" });
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to confirm payroll payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRun = async (run: HrPayrollRun) => {
    clearAlerts();
    setSubmitting(true);
    try {
      await cancelPayrollRun(run.id, "Cancelled by Super Admin prior to payment");
      setSuccess(`Payroll run ${run.period_label} cancelled.`);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to cancel payroll run.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    clearAlerts();
    setSubmitting(true);
    try {
      const parsed = JSON.parse(ruleConfigText);
      await updatePayrollRule(profile, editingRule.id, {
        is_active: ruleActive,
        effective_from: ruleEffective,
        config_json: parsed,
        statutory_reference: ruleRefText,
      });
      setSuccess(`Payroll rule "${editingRule.rule_name}" updated.`);
      setEditingRule(null);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Invalid JSON or failed to update payroll rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateBenefit = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      await submitStaffBenefitOrClaim(profile, {
        staff_id: benefitForm.staff_id,
        category: benefitForm.category,
        title: benefitForm.title,
        description: benefitForm.description,
        amount: Number(benefitForm.amount || 0),
        effective_date: benefitForm.effective_date,
        eligibility_notes: benefitForm.eligibility_notes,
        receipt_reference: benefitForm.receipt_reference,
      });
      setSuccess("Staff benefit / welfare entry logged for maker-checker approval.");
      setShowBenefitModal(false);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to create benefit entry.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecideBenefit = async (benefit: HrStaffBenefit, decision: "approved" | "rejected") => {
    clearAlerts();
    setSubmitting(true);
    try {
      await decideStaffBenefit({ benefitId: benefit.id, decision });
      setSuccess(`Benefit/claim "${benefit.title}" marked ${decision}.`);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to decide benefit/claim.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmBenefitPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payBenefitModal) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await confirmBenefitPayment({
        benefitId: payBenefitModal.id,
        paymentReference: benefitPayForm.reference,
        paymentMethod: benefitPayForm.method,
        paymentDate: benefitPayForm.date,
      });
      setSuccess(`Benefit/reimbursement "${payBenefitModal.title}" confirmed PAID and posted to Finance Expenses.`);
      setPayBenefitModal(null);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to confirm benefit payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecideLoan = async (e: FormEvent) => {
    e.preventDefault();
    if (!decideLoanModal) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await decideStaffLoan({
        loanId: decideLoanModal.id,
        decision: loanDecideForm.decision,
        approvedAmount:
          loanDecideForm.decision === "approved" ? Number(loanDecideForm.approved_amount || 0) : undefined,
        tenureMonths:
          loanDecideForm.decision === "approved" ? Number(loanDecideForm.tenure_months || 1) : undefined,
        repaymentStartDate: loanDecideForm.repayment_start_date,
        comment: loanDecideForm.comment,
      });
      setSuccess(`Loan ${decideLoanModal.loan_number} ${loanDecideForm.decision}.`);
      setDecideLoanModal(null);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to process loan decision.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisburseLoan = async (e: FormEvent) => {
    e.preventDefault();
    if (!disburseLoanModal) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await disburseStaffLoan({
        loanId: disburseLoanModal.id,
        disbursementReference: disburseForm.reference,
        disbursementMethod: disburseForm.method,
        disbursementDate: disburseForm.date,
      });
      setSuccess(`Loan ${disburseLoanModal.loan_number} disbursed and posted to Finance Expenses.`);
      setDisburseLoanModal(null);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to disburse staff loan.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordRepayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!repayLoanModal) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await recordLoanRepayment({
        loanId: repayLoanModal.id,
        amount: Number(repayForm.amount || 0),
        source: repayForm.source,
        repaymentDate: repayForm.date,
        paymentReference: repayForm.reference,
        notes: repayForm.notes,
      });
      setSuccess(`Repayment recorded on loan ${repayLoanModal.loan_number}.`);
      setRepayLoanModal(null);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to record repayment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDeduction = async (e: FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setSubmitting(true);
    try {
      await createStaffDeduction(profile, {
        staff_id: dedForm.staff_id,
        deduction_type: dedForm.deduction_type,
        name: dedForm.name,
        calculation_mode: dedForm.calculation_mode,
        amount: Number(dedForm.amount || 0),
        percentage_rate: Number(dedForm.percentage_rate || 0),
        schedule_type: dedForm.schedule_type,
        effective_from: dedForm.effective_from,
        effective_to: dedForm.effective_to || null,
        authorization_notes: dedForm.authorization_notes,
      });
      setSuccess(`Deduction "${dedForm.name}" scheduled.`);
      setShowDeductionModal(false);
      await loadFinanceData();
    } catch (err: any) {
      setError(err?.message || "Failed to schedule deduction.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportFinanceCsv = () => {
    if (!perms.export_hr_financial_reports || !bundle || !summary) return;
    const rows: string[][] = [
      ["ABLEBIZ SUITE - HR FINANCIAL & PAYROLL SUMMARY REPORT"],
      ["Generated At", new Date().toISOString()],
      ["Generated By", `${profile.full_name} (${getRoleTitle(profile.role)})`],
      [],
      ["METRIC", "AMOUNT (NGN)"],
      ["Active Monthly Gross Payroll Commitment", String(summary.activeMonthlyPayrollCommitment)],
      ["Total Paid Gross Payroll", String(summary.totalPaidGross)],
      ["Total Paid Net Payroll", String(summary.totalPaidNet)],
      ["Total Statutory Deductions (Paid Runs)", String(summary.totalStatutoryDeductions)],
      ["Total Voluntary Deductions (Paid Runs)", String(summary.totalVoluntaryDeductions)],
      ["Total Payroll Loan Repayments", String(summary.totalLoanPayrollDeductions)],
      ["Total Employer Statutory Contributions", String(summary.totalPaidEmployerContrib)],
      ["Direct Paid Benefits & Reimbursements", String(summary.totalDirectPaidBenefits)],
      ["Total Paid Staff Cost", String(summary.totalStaffCostPaid)],
      ["Approved Unpaid Payroll Liability", String(summary.approvedUnpaidPayrollTotal)],
      ["Outstanding Staff Loans Balance", String(summary.outstandingStaffLoansTotal)],
      [],
      ["PERIOD", "TITLE", "STATUS", "PAYMENT STATUS", "STAFF", "GROSS", "DEDUCTIONS", "NET PAY", "PAYMENT REF"],
    ];
    for (const run of bundle.payrollRuns) {
      rows.push([
        run.period_label,
        `"${(run.title || "").replace(/"/g, '""')}"`,
        run.status,
        run.payment_status,
        String(run.employee_count),
        String(run.total_gross),
        String(run.total_deductions),
        String(run.total_net_pay),
        run.payment_reference || "",
      ]);
    }
    const csv = "data:text/csv;charset=utf-8," + rows.map((r) => r.join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = encodeURI(csv);
    a.download = `ablebiz_hr_financial_report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (loading && !bundle) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 animate-pulse">
              <div className="h-3 w-24 rounded bg-slate-200" />
              <div className="mt-3 h-7 w-28 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (bundle && !bundle.tablesReady) {
    return (
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-xs text-amber-950">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">HR Financial Management Migration Pending</p>
            <p className="mt-1">
              Execute <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">implementation/MIGRATION_HR_FINANCIAL_MANAGEMENT.sql</code> in Supabase to enable Compensation, Payroll, Payslips, Benefits, Loans, and Deductions.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Alerts */}
      {error && (
        <div role="alert" className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError("")} className="font-bold text-red-600 hover:text-red-900">✕</button>
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{success}</span>
          </div>
          <button type="button" onClick={() => setSuccess("")} className="font-bold text-emerald-700 hover:text-emerald-950">✕</button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 0: HR FINANCIAL OVERVIEW (EXECUTIVE LANDING PAGE)                */}
      {/* ==================================================================== */}
      {activeTab === "finance-overview" && bundle && summary && (
        <HrFinancialOverviewView
          profile={profile}
          staffList={staffList}
          bundle={bundle}
          summary={summary}
          perms={perms}
          loading={loading}
          onRefresh={loadFinanceData}
          onNavigateTab={onNavigateTab}
        />
      )}

      {/* ==================================================================== */}
      {/* TAB 1: EMPLOYEE COMPENSATION & SALARY STRUCTURES                     */}
      {/* ==================================================================== */}
      {activeTab === "compensation" && bundle && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-[#0A2558]">Employee Compensation &amp; Salary Structures</h2>
              <p className="text-xs text-slate-500">
                Salary structures, remuneration components, effective dates, and immutable historical salary change auditability.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadFinanceData}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {perms.manage_compensation && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowStructModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    New Salary Structure
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCompModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Set / Revise Compensation
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Compensation KPI Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Monthly Gross Commitment</span>
              <p className="mt-1.5 text-lg font-extrabold text-[#0A2558]">{formatNgn(summary?.activeMonthlyPayrollCommitment)}</p>
              <p className="text-[11px] text-slate-500">{activeComps.length} configured staff</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Salary Structures</span>
              <p className="mt-1.5 text-lg font-extrabold text-slate-900">{bundle.salaryStructures.length}</p>
              <p className="text-[11px] text-slate-500">Reusable pay-grade templates</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Unconfigured Active Staff</span>
              <p className={`mt-1.5 text-lg font-extrabold ${activeStaffWithoutComp.length > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                {activeStaffWithoutComp.length}
              </p>
              <p className="text-[11px] text-slate-500">
                {activeStaffWithoutComp.length > 0 ? "Missing compensation assignment" : "All active staff configured"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Historical Revisions</span>
              <p className="mt-1.5 text-lg font-extrabold text-slate-900">
                {bundle.compensations.filter((c) => !c.is_current).length}
              </p>
              <p className="text-[11px] text-slate-500">Preserved for audit trail</p>
            </div>
          </div>

          {activeStaffWithoutComp.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>
                  <strong>{activeStaffWithoutComp.length} active employee(s)</strong> do not yet have a compensation record:{" "}
                  {activeStaffWithoutComp.slice(0, 4).map((s) => s.full_name).join(", ")}
                  {activeStaffWithoutComp.length > 4 ? ` +${activeStaffWithoutComp.length - 4} more` : ""}.
                </span>
              </div>
              {perms.manage_compensation && (
                <button
                  type="button"
                  onClick={() => {
                    setCompForm((f) => ({ ...f, staff_id: activeStaffWithoutComp[0].id }));
                    setShowCompModal(true);
                  }}
                  className="rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Assign Next Staff
                </button>
              )}
            </div>
          )}

          {/* Salary Structures Strip */}
          {bundle.salaryStructures.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {bundle.salaryStructures.map((st) => {
                const defaultGross = roundMoney(
                  Number(st.default_basic_salary || 0) +
                    Number(st.default_housing_allowance || 0) +
                    Number(st.default_transport_allowance || 0)
                );
                return (
                  <div key={st.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0A2558]">
                        {st.code}
                      </span>
                      <span className="text-[11px] font-extrabold text-[#0A2558]">{formatNgn(defaultGross)}</span>
                    </div>
                    <p className="mt-2 text-xs font-bold text-slate-900">{st.name}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Basic: {formatNgn(st.default_basic_salary)} • Housing: {formatNgn(st.default_housing_allowance)} • Transport: {formatNgn(st.default_transport_allowance)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Active Employee Compensation Table with Search/Filter/Sort */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Current Employee Remuneration ({filteredActiveComps.length} of {activeComps.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={compSearch}
                    onChange={(e) => setCompSearch(e.target.value)}
                    placeholder="Search staff or grade..."
                    className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
                  />
                </div>
                <select
                  aria-label="Filter compensation by department"
                  value={compDeptFilter}
                  onChange={(e) => setCompDeptFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Departments</option>
                  {compDepartments.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <select
                  aria-label="Sort compensation records"
                  value={compSort}
                  onChange={(e) => setCompSort(e.target.value as any)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="name">Sort: Name</option>
                  <option value="gross_desc">Sort: Highest Gross</option>
                  <option value="effective_desc">Sort: Latest Effective</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Structure &amp; Eligibility</th>
                    <th className="px-4 py-3 text-right">Basic</th>
                    <th className="px-4 py-3 text-right">Housing</th>
                    <th className="px-4 py-3 text-right">Transport</th>
                    <th className="px-4 py-3 text-right">Other Allow.</th>
                    <th className="px-4 py-3 text-right">Monthly Gross</th>
                    <th className="px-4 py-3">Effective From</th>
                    {perms.manage_compensation && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredActiveComps.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        {activeComps.length === 0
                          ? "No employee compensation records configured yet. Click 'Set / Revise Compensation' to assign pay components."
                          : "No compensation records match your current search or department filter."}
                      </td>
                    </tr>
                  ) : (
                    filteredActiveComps.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{c.staff?.full_name || "Staff"}</div>
                          <div className="text-[11px] text-slate-500">{c.staff?.department || "—"}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            {c.structure ? (
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                {c.structure.code}
                              </span>
                            ) : (
                              <span className="text-slate-400">Custom</span>
                            )}
                            {c.bonus_eligible && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                                BONUS
                              </span>
                            )}
                            {c.commission_eligible && (
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold text-blue-700">
                                COMM
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium">{formatNgn(c.basic_salary)}</td>
                        <td className="px-4 py-3 text-right text-slate-600">{formatNgn(c.housing_allowance)}</td>
                        <td className="px-4 py-3 text-right text-slate-600">{formatNgn(c.transport_allowance)}</td>
                        <td className="px-4 py-3 text-right text-slate-600">{formatNgn(c.other_allowances_total)}</td>
                        <td className="px-4 py-3 text-right font-extrabold text-[#0A2558]">{formatNgn(c.monthly_gross)}</td>
                        <td className="px-4 py-3 text-slate-600">{c.effective_from}</td>
                        {perms.manage_compensation && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCompForm({
                                  staff_id: c.staff_id,
                                  structure_id: c.structure_id || "",
                                  basic_salary: String(c.basic_salary),
                                  housing_allowance: String(c.housing_allowance),
                                  transport_allowance: String(c.transport_allowance),
                                  other_allowance_name: c.other_allowances?.[0]?.name || "",
                                  other_allowance_amount: String(c.other_allowances?.[0]?.amount || 0),
                                  bonus_eligible: c.bonus_eligible,
                                  commission_eligible: c.commission_eligible,
                                  effective_from: new Date().toISOString().slice(0, 10),
                                  bank_name: c.bank_name || "",
                                  account_number_masked: c.account_number_masked || "",
                                  change_reason: "",
                                });
                                setShowCompModal(true);
                              }}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-[#0A2558] hover:bg-slate-50 cursor-pointer"
                            >
                              Revise
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historical Revisions */}
          {bundle.compensations.some((c) => !c.is_current) && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-slate-500" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Compensation Audit History ({bundle.compensations.filter((c) => !c.is_current).length})
                  </h3>
                </div>
                <span className="text-[11px] text-slate-400">Immutable historical salary snapshots</span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {bundle.compensations
                  .filter((c) => !c.is_current)
                  .slice(0, 20)
                  .map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <span className="font-bold text-slate-800">{h.staff?.full_name || "Staff"}</span>
                        <span className="ml-2 text-slate-500">
                          {h.effective_from} → {h.effective_to || "Superseded"}
                        </span>
                        {h.change_reason && <span className="ml-2 text-slate-400">({h.change_reason})</span>}
                      </div>
                      <span className="font-semibold text-slate-700">{formatNgn(h.monthly_gross)}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: MONTHLY PAYROLL & CONFIGURABLE NIGERIAN RULES                 */}
      {/* ==================================================================== */}
      {activeTab === "payroll" && bundle && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-base font-bold text-[#0A2558]">Payroll Runs, Governance &amp; Payment Confirmation</h2>
              <p className="text-xs text-slate-500">
                Strict 3-stage control: Prepare &amp; Review → Managing Director Approval (Unpaid) → Separate Finance Payment Confirmation (posts single Finance Expense).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <Settings className="h-3.5 w-3.5" />
                Nigerian Statutory Rules ({bundle.rules.filter((r) => r.is_active).length} Active)
              </button>
              {perms.prepare_payroll && (
                <button
                  type="button"
                  onClick={() => setShowRunModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Monthly Payroll Run
                </button>
              )}
            </div>
          </div>

          {/* Payroll Runs List */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Payroll Periods ({filteredPayrollRuns.length})
                </h3>
                <select
                  aria-label="Filter payroll runs by status"
                  value={payrollStatusFilter}
                  onChange={(e) => setPayrollStatusFilter(e.target.value)}
                  className="h-7 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">All</option>
                  <option value="draft">Draft</option>
                  <option value="in_review">In Review</option>
                  <option value="approved">Approved</option>
                  <option value="paid">Paid</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              {filteredPayrollRuns.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  {bundle.payrollRuns.length === 0
                    ? "No payroll runs prepared yet."
                    : "No payroll runs match the selected status."}
                </p>
              ) : (
                filteredPayrollRuns.map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedRunId(run.id)}
                    className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                      selectedRun?.id === run.id
                        ? "border-[#0A2558] bg-blue-50/50 ring-1 ring-[#0A2558]/20"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900">{run.period_label}</span>
                      <div className="flex items-center gap-1">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[run.status] || ""}`}>
                          {run.status.replace(/_/g, " ")}
                        </span>
                        {run.status === "approved" && (
                          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            UNPAID
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 truncate">{run.title}</p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">{run.employee_count} staff</span>
                      <span className="font-bold text-[#0A2558]">Net: {formatNgn(run.total_net_pay)}</span>
                    </div>
                  </button>
                ))
              )}
            </div>

            {/* Selected Payroll Run Details */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              {!selectedRun ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Select or create a monthly payroll period to review calculations, approvals, and payment status.
                </div>
              ) : (
                <>
                  {/* 4-Stage Visual Payroll Progress & Next Required Action Banner */}
                  {selectedRun.status !== "cancelled" && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 text-[10px]">
                        {[
                          { key: "draft", label: "1. Draft" },
                          { key: "in_review", label: "2. In Review" },
                          { key: "approved", label: "3. Approved (Unpaid)" },
                          { key: "paid", label: "4. Paid & Posted" },
                        ].map((stage, idx) => {
                          const order = ["draft", "in_review", "approved", "paid"];
                          const curIdx = order.indexOf(selectedRun.status);
                          const isDone = curIdx > idx || (selectedRun.status === "paid" && idx === 3);
                          const isCur = curIdx === idx && selectedRun.status !== "paid";
                          return (
                            <div
                              key={stage.key}
                              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold border ${
                                isDone
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                  : isCur
                                  ? "bg-[#0A2558] border-[#0A2558] text-white"
                                  : "bg-white border-slate-200 text-slate-400"
                              }`}
                            >
                              {isDone ? <CheckCircle2 className="h-3 w-3 shrink-0" /> : <Clock className="h-3 w-3 shrink-0" />}
                              <span className="truncate">{stage.label}</span>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-slate-700">
                        <strong className="text-[#0A2558]">Next Required Action:</strong>{" "}
                        {selectedRun.status === "draft"
                          ? "Review included employees and deductions below, then click 'Submit for Approval' to route to the Managing Director."
                          : selectedRun.status === "in_review"
                          ? "Awaiting Managing Director (Super Admin) approval. Approval locks items, generates payslips, and posts a confirmed liability to Finance Cash Flow Forecast (remains UNPAID)."
                          : selectedRun.status === "approved"
                          ? "Payroll is APPROVED but UNPAID. Finance (Accounts Officer or Super Admin) must separately confirm bank payout and enter the payment reference to post the Finance Expense."
                          : `Payroll payment confirmed on ${selectedRun.paid_at?.slice(0, 10) || "record"} (Ref: ${selectedRun.payment_reference || "—"}). Payslips updated to PAID and single Finance Expense posted.`}
                      </p>
                    </div>
                  )}

                  {/* Validation & Exception Alerts */}
                  {(activeStaffWithoutComp.length > 0 || selectedRunItems.some((i) => !i.is_included)) && selectedRun.status === "draft" && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950 flex flex-wrap items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                      <span>
                        <strong>Validation Notice:</strong>{" "}
                        {activeStaffWithoutComp.length > 0 && `${activeStaffWithoutComp.length} active staff member(s) have no compensation record and were not added. `}
                        {selectedRunItems.filter((i) => !i.is_included).length > 0 &&
                          `${selectedRunItems.filter((i) => !i.is_included).length} employee(s) currently excluded from this run.`}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900">{selectedRun.title}</h3>
                        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[selectedRun.status] || ""}`}>
                          {selectedRun.status.replace(/_/g, " ")}
                        </span>
                        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[selectedRun.payment_status] || ""}`}>
                          Payment: {selectedRun.payment_status}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Period: {selectedRun.period_label} • Pay Date: {selectedRun.pay_date || "—"} • Prepared by: {selectedRun.preparer?.full_name || "Staff"}
                        {selectedRun.approver?.full_name && ` • Approved by: ${selectedRun.approver.full_name}`}
                        {selectedRun.payment_reference && ` • Ref: ${selectedRun.payment_reference}`}
                      </p>
                      {selectedRun.finance_expense_id && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Posted to Finance Expenses Ledger (ID: {selectedRun.finance_expense_id.slice(0, 8)}…)
                        </p>
                      )}
                      {selectedRun.status === "approved" && selectedRun.projected_expense_id && !selectedRun.finance_expense_id && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Confirmed liability in Finance Cash Flow Forecast — awaiting separate Finance payment confirmation.
                        </p>
                      )}
                    </div>

                    {/* Workflow Action Buttons (With Consequential Action Confirmation) */}
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedRun.status === "draft" && perms.prepare_payroll && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            setPendingConfirm({
                              title: `Submit ${selectedRun.period_label} Payroll for Approval?`,
                              message: `This routes ${selectedRun.employee_count} included employee(s) totaling ${formatNgn(selectedRun.total_net_pay)} net pay to the Managing Director for review. No payments or Finance expenses are posted yet.`,
                              confirmLabel: "Submit for Approval",
                              tone: "amber",
                              onConfirm: () => handleSubmitRun(selectedRun),
                            })
                          }
                          className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                        >
                          Submit for Approval
                        </button>
                      )}
                      {selectedRun.status === "in_review" && perms.approve_payroll && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            setPendingConfirm({
                              title: `Approve ${selectedRun.period_label} Payroll Run?`,
                              message: `Approving locks ${selectedRun.employee_count} payroll line(s) (${formatNgn(selectedRun.total_net_pay)} net), generates employee payslips, and records a confirmed salary liability in Cash Flow Forecast. Payment status will remain UNPAID until Finance separately confirms payout.`,
                              confirmLabel: "Approve Payroll (Mark Unpaid)",
                              tone: "primary",
                              onConfirm: () => handleApproveRun(selectedRun),
                            })
                          }
                          className="rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] disabled:opacity-50 cursor-pointer"
                        >
                          Approve Payroll (Mark Unpaid)
                        </button>
                      )}
                      {selectedRun.status === "approved" && selectedRun.payment_status === "unpaid" && perms.confirm_payroll_payment && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setPayRunModal(selectedRun)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Confirm Payment &amp; Post Expense
                        </button>
                      )}
                      {selectedRun.status !== "paid" && selectedRun.status !== "cancelled" && perms.approve_payroll && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            setPendingConfirm({
                              title: `Cancel ${selectedRun.period_label} Payroll Run?`,
                              message: `Cancelling marks this payroll run as cancelled and voids any unpaid cash-flow forecast entry. Paid runs can never be cancelled.`,
                              confirmLabel: "Cancel Payroll Run",
                              tone: "danger",
                              onConfirm: () => handleCancelRun(selectedRun),
                            })
                          }
                          className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                        >
                          Cancel Run
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Run Totals */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="text-[10px] font-bold uppercase text-slate-400">Total Gross</span>
                      <p className="mt-1 font-extrabold text-slate-900">{formatNgn(selectedRun.total_gross)}</p>
                    </div>
                    <div className="rounded-xl bg-amber-50/70 p-3">
                      <span className="text-[10px] font-bold uppercase text-amber-700">Deductions</span>
                      <p className="mt-1 font-extrabold text-amber-900">{formatNgn(selectedRun.total_deductions)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 p-3">
                      <span className="text-[10px] font-bold uppercase text-emerald-700">Total Net Pay</span>
                      <p className="mt-1 font-extrabold text-emerald-900">{formatNgn(selectedRun.total_net_pay)}</p>
                    </div>
                    <div className="rounded-xl bg-blue-50/70 p-3">
                      <span className="text-[10px] font-bold uppercase text-blue-700">Employer Contrib.</span>
                      <p className="mt-1 font-extrabold text-[#0A2558]">{formatNgn(selectedRun.total_employer_contributions)}</p>
                    </div>
                  </div>

                  {/* Search Employee Payroll Lines */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Employee Breakdown ({filteredRunItems.length} of {selectedRunItems.length})
                    </span>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        value={payrollItemSearch}
                        onChange={(e) => setPayrollItemSearch(e.target.value)}
                        placeholder="Filter employee..."
                        className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
                      />
                    </div>
                  </div>

                  {/* Per-Employee Payroll Items */}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5">Employee</th>
                          <th className="px-3 py-2.5 text-right">Basic</th>
                          <th className="px-3 py-2.5 text-right">Allowances</th>
                          <th className="px-3 py-2.5 text-right">Gross</th>
                          <th className="px-3 py-2.5 text-right">Deductions</th>
                          <th className="px-3 py-2.5 text-right">Net Pay</th>
                          <th className="px-3 py-2.5 text-right">Status / Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRunItems.map((item) => {
                          const slip = selectedRunPayslips.find((p) => p.payroll_item_id === item.id);
                          return (
                            <tr key={item.id} className={!item.is_included ? "bg-slate-50/80 opacity-60" : ""}>
                              <td className="px-3 py-2.5">
                                <div className="font-bold text-slate-900">{item.staff?.full_name || "Staff"}</div>
                                <div className="text-[10px] text-slate-400">
                                  {item.staff?.department || "Operations"}
                                  {item.loan_deductions_total > 0 && ` • Loan Ded: ${formatNgn(item.loan_deductions_total)}`}
                                </div>
                                {!item.is_included && (
                                  <div className="text-[10px] text-red-600">Excluded: {item.exclusion_reason || "Excluded"}</div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right">{formatNgn(item.basic_salary)}</td>
                              <td className="px-3 py-2.5 text-right">
                                {formatNgn(item.housing_allowance + item.transport_allowance + item.other_allowances_total)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold">{formatNgn(item.gross_pay)}</td>
                              <td className="px-3 py-2.5 text-right text-amber-800">{formatNgn(item.total_deductions)}</td>
                              <td className="px-3 py-2.5 text-right font-extrabold text-emerald-800">{formatNgn(item.net_pay)}</td>
                              <td className="px-3 py-2.5 text-right">
                                {selectedRun.status === "draft" && perms.prepare_payroll ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      clearAlerts();
                                      try {
                                        await togglePayrollItemInclusion(item.id, selectedRun.id, !item.is_included);
                                        await loadFinanceData();
                                      } catch (err: any) {
                                        setError(err?.message || "Could not toggle employee inclusion.");
                                      }
                                    }}
                                    className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  >
                                    {item.is_included ? "Exclude" : "Include"}
                                  </button>
                                ) : slip ? (
                                  <button
                                    type="button"
                                    onClick={() => downloadPayslipPdf(slip)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-[#0A2558] hover:bg-blue-100 cursor-pointer"
                                  >
                                    <Download className="h-3 w-3" />
                                    Payslip PDF
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-slate-400">{item.payment_status}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: BENEFITS, WELFARE & REIMBURSEMENTS                            */}
      {/* ==================================================================== */}
      {activeTab === "benefits" && bundle && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-[#0A2558]">Staff Benefits, Welfare Allowances &amp; Reimbursements</h2>
              <p className="text-xs text-slate-500">
                Manage benefit categories, employee applications, eligibility notes, maker-checker approvals, and separate Finance payout confirmations.
              </p>
            </div>
            {perms.manage_compensation && (
              <button
                type="button"
                onClick={() => setShowBenefitModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Grant Benefit / Bonus
              </button>
            )}
          </div>

          {/* Benefits KPI Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pending Approval</span>
              <p className="mt-1.5 text-lg font-extrabold text-amber-800">
                {bundle.benefits.filter((b) => b.status === "pending").length}
              </p>
              <p className="text-[11px] text-slate-500">
                {formatNgn(bundle.benefits.filter((b) => b.status === "pending").reduce((s, b) => s + Number(b.amount || 0), 0))}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Approved &amp; Unpaid</span>
              <p className="mt-1.5 text-lg font-extrabold text-blue-900">
                {bundle.benefits.filter((b) => b.status === "approved" && b.payment_status === "unpaid").length}
              </p>
              <p className="text-[11px] text-slate-500">
                {formatNgn(bundle.benefits.filter((b) => b.status === "approved" && b.payment_status === "unpaid").reduce((s, b) => s + Number(b.amount || 0), 0))}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Paid Out</span>
              <p className="mt-1.5 text-lg font-extrabold text-emerald-700">{formatNgn(summary?.totalDirectPaidBenefits)}</p>
              <p className="text-[11px] text-slate-500">Posted to Finance Expenses</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Reimbursement Claims</span>
              <p className="mt-1.5 text-lg font-extrabold text-slate-900">
                {bundle.benefits.filter((b) => b.category === "reimbursement").length}
              </p>
              <p className="text-[11px] text-slate-500">Employee out-of-pocket claims</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-slate-500">
                Benefits &amp; Claims ({filteredBenefits.length} of {bundle.benefits.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={benefitSearch}
                    onChange={(e) => setBenefitSearch(e.target.value)}
                    placeholder="Search staff, title or ref..."
                    className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
                  />
                </div>
                <select
                  aria-label="Filter benefits by category"
                  value={benefitCatFilter}
                  onChange={(e) => setBenefitCatFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Categories</option>
                  <option value="bonus">Bonus</option>
                  <option value="welfare_allowance">Welfare Allowance</option>
                  <option value="reimbursement">Reimbursement</option>
                  <option value="medical">Medical</option>
                  <option value="other">Other</option>
                </select>
                <select
                  aria-label="Filter benefits by status"
                  value={benefitStatusFilter}
                  onChange={(e) => setBenefitStatusFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Category, Title &amp; Docs</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Approval</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBenefits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {bundle.benefits.length === 0
                          ? "No staff benefits or reimbursement claims recorded yet."
                          : "No benefit or reimbursement records match your active filters."}
                      </td>
                    </tr>
                  ) : (
                    filteredBenefits.map((b) => {
                      const elig = evaluateFinancialRequestDecisionEligibility(profile, b.staff_id, b.staff?.role);
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{b.staff?.full_name || "Staff"}</div>
                            <div className="text-[11px] text-slate-500">{b.effective_date}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                              {b.category.replace(/_/g, " ")}
                            </span>
                            <div className="mt-1 font-semibold text-slate-900">{b.title}</div>
                            {b.eligibility_notes && (
                              <div className="text-[10px] text-slate-500">Eligibility: {b.eligibility_notes}</div>
                            )}
                            {b.receipt_reference && (
                              <div className="text-[10px] text-slate-400">Supporting Ref: {b.receipt_reference}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold text-slate-900">{formatNgn(b.amount)}</td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[b.status] || ""}`}>
                              {b.status}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[b.payment_status] || ""}`}>
                              {b.payment_status.replace(/_/g, " ")}
                            </span>
                            {b.payment_reference && (
                              <div className="mt-0.5 text-[10px] text-slate-400">Ref: {b.payment_reference}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {b.status === "pending" && elig.allowed && (
                                <>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() =>
                                      setPendingConfirm({
                                        title: `Approve "${b.title}"?`,
                                        message: `Approve ${formatNgn(b.amount)} (${b.category.replace(/_/g, " ")}) for ${b.staff?.full_name || "Staff"}? Payment remains UNPAID until Finance separately confirms disbursement.`,
                                        confirmLabel: "Approve Request",
                                        tone: "primary",
                                        onConfirm: () => handleDecideBenefit(b, "approved"),
                                      })
                                    }
                                    className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() =>
                                      setPendingConfirm({
                                        title: `Reject "${b.title}"?`,
                                        message: `Reject ${formatNgn(b.amount)} (${b.category.replace(/_/g, " ")}) requested for ${b.staff?.full_name || "Staff"}?`,
                                        confirmLabel: "Reject Request",
                                        tone: "danger",
                                        onConfirm: () => handleDecideBenefit(b, "rejected"),
                                      })
                                    }
                                    className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {b.status === "approved" && b.payment_status === "unpaid" && perms.disburse_loans_benefits && (
                                <button
                                  type="button"
                                  onClick={() => setPayBenefitModal(b)}
                                  className="rounded-lg bg-[#0A2558] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#061738] cursor-pointer"
                                >
                                  Confirm Payment
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: STAFF LOANS & SALARY ADVANCES                                 */}
      {/* ==================================================================== */}
      {activeTab === "loans" && bundle && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h2 className="text-base font-extrabold text-[#0A2558]">Staff Loans, Salary Advances &amp; Repayment Tracking</h2>
            <p className="text-xs text-slate-500">
              Review applications, disbursements, repayment progress, overdue repayment checks, and full repayment ledger history.
            </p>
          </div>

          {/* Loans KPI Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Outstanding Portfolio</span>
              <p className="mt-1.5 text-lg font-extrabold text-rose-700">{formatNgn(summary?.outstandingStaffLoansTotal)}</p>
              <p className="text-[11px] text-slate-500">{summary?.activeLoansCount || 0} active repaying loan(s)</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pending Review</span>
              <p className="mt-1.5 text-lg font-extrabold text-amber-800">{summary?.pendingLoansCount || 0}</p>
              <p className="text-[11px] text-slate-500">Awaiting management decision</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Approved • Undisbursed</span>
              <p className="mt-1.5 text-lg font-extrabold text-blue-900">{summary?.approvedAwaitingDisbursementLoansCount || 0}</p>
              <p className="text-[11px] text-slate-500">Awaiting Finance disbursement</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Settled / Closed Loans</span>
              <p className="mt-1.5 text-lg font-extrabold text-emerald-700">
                {bundle.loans.filter((l) => l.status === "settled").length}
              </p>
              <p className="text-[11px] text-slate-500">
                {bundle.loanRepayments.length} repayment record(s) logged
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-slate-500">
                Loan &amp; Advance Portfolio ({filteredLoans.length} of {bundle.loans.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={loanSearch}
                    onChange={(e) => setLoanSearch(e.target.value)}
                    placeholder="Search loan no or staff..."
                    className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
                  />
                </div>
                <select
                  aria-label="Filter loans by status"
                  value={loanStatusFilter}
                  onChange={(e) => setLoanStatusFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="disbursed">Disbursed</option>
                  <option value="repaying">Repaying</option>
                  <option value="settled">Settled</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Loan No &amp; Staff</th>
                    <th className="px-4 py-3">Type &amp; Reason</th>
                    <th className="px-4 py-3 text-right">Approved / Monthly</th>
                    <th className="px-4 py-3">Repayment Progress</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLoans.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {bundle.loans.length === 0
                          ? "No staff loan or salary advance applications yet."
                          : "No loans match your current search or status filter."}
                      </td>
                    </tr>
                  ) : (
                    filteredLoans.map((loan) => {
                      const elig = evaluateFinancialRequestDecisionEligibility(profile, loan.staff_id, loan.staff?.role);
                      const principal = Number(loan.approved_amount ?? loan.requested_amount ?? 0);
                      const repaid = Number(loan.total_repaid || 0);
                      const progressPct =
                        principal > 0 ? Math.min(100, Math.round((repaid / principal) * 100)) : 0;
                      const overdue = isLoanOverdue(loan);
                      const loanRepayments = bundle.loanRepayments.filter((r) => r.loan_id === loan.id);
                      const isExpanded = expandedLoanId === loan.id;

                      return (
                        <Fragment key={loan.id}>
                          <tr className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-mono text-[11px] font-bold text-[#0A2558]">{loan.loan_number}</div>
                              <div className="font-bold text-slate-900">{loan.staff?.full_name || "Staff"}</div>
                              {loan.repayment_start_date && (
                                <div className="text-[10px] text-slate-400">Start: {loan.repayment_start_date}</div>
                              )}
                            </td>
                            <td className="px-4 py-3 max-w-xs">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                {loan.loan_type.replace(/_/g, " ")}
                              </span>
                              <p className="mt-1 text-[11px] text-slate-600 line-clamp-2">{loan.reason}</p>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="font-bold text-slate-900">
                                {loan.approved_amount != null ? formatNgn(loan.approved_amount) : `Req: ${formatNgn(loan.requested_amount)}`}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {loan.monthly_installment ? `${formatNgn(loan.monthly_installment)}/mo` : "—"} • {loan.tenure_months} mo
                              </div>
                            </td>
                            <td className="px-4 py-3 min-w-[170px]">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-extrabold text-amber-900">Bal: {formatNgn(loan.outstanding_balance)}</span>
                                <span className="text-[10px] font-semibold text-slate-500">{progressPct}%</span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${loan.status === "settled" ? "bg-emerald-600" : overdue ? "bg-red-500" : "bg-[#0A2558]"}`}
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                              <div className="mt-1 text-[10px] text-slate-400">
                                Repaid: {formatNgn(repaid)} ({loanRepayments.length} payment{loanRepayments.length === 1 ? "" : "s"})
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col items-start gap-1">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[loan.status] || ""}`}>
                                  {loan.status}
                                </span>
                                {overdue && (
                                  <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[9px] font-extrabold uppercase text-red-700">
                                    OVERDUE CHECK
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setExpandedLoanId(isExpanded ? null : loan.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                >
                                  {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                                  Schedule
                                </button>
                                {loan.status === "pending" && elig.allowed && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDecideLoanModal(loan);
                                      setLoanDecideForm({
                                        decision: "approved",
                                        approved_amount: String(loan.requested_amount),
                                        tenure_months: String(loan.tenure_months),
                                        repayment_start_date: new Date().toISOString().slice(0, 10),
                                        comment: "",
                                      });
                                    }}
                                    className="rounded-lg bg-[#0A2558] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#061738] cursor-pointer"
                                  >
                                    Review
                                  </button>
                                )}
                                {loan.status === "approved" && perms.disburse_loans_benefits && (
                                  <button
                                    type="button"
                                    onClick={() => setDisburseLoanModal(loan)}
                                    className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 cursor-pointer"
                                  >
                                    Disburse
                                  </button>
                                )}
                                {(loan.status === "repaying" || loan.status === "disbursed") && perms.disburse_loans_benefits && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRepayLoanModal(loan);
                                      setRepayForm({
                                        amount: String(loan.outstanding_balance),
                                        source: "full_settlement",
                                        date: new Date().toISOString().slice(0, 10),
                                        reference: "",
                                        notes: "",
                                      });
                                    }}
                                    className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-[#0A2558] hover:bg-blue-100 cursor-pointer"
                                  >
                                    Record Repayment
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr key={`${loan.id}-ledger`} className="bg-slate-50/70">
                              <td colSpan={6} className="px-5 py-3.5">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5">
                                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                      Repayment Terms &amp; Closure Status
                                    </p>
                                    <p className="text-slate-700">
                                      Principal: <strong>{formatNgn(principal)}</strong> • Tenure: <strong>{loan.tenure_months} month(s)</strong> • Monthly Installment:{" "}
                                      <strong>{loan.monthly_installment ? formatNgn(loan.monthly_installment) : "—"}</strong>
                                    </p>
                                    <p className="text-slate-600">
                                      Disbursement Ref: <strong>{loan.disbursement_reference || "Not yet disbursed"}</strong>
                                      {loan.settled_at && ` • Settled on: ${loan.settled_at.slice(0, 10)}`}
                                    </p>
                                    {loan.reviewer_comment && (
                                      <p className="text-[11px] text-slate-500">Reviewer Note: {loan.reviewer_comment}</p>
                                    )}
                                  </div>
                                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5">
                                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                      Recorded Repayment History ({loanRepayments.length})
                                    </p>
                                    {loanRepayments.length === 0 ? (
                                      <p className="text-[11px] text-slate-400">
                                        No repayments recorded yet. Payroll-linked deductions or manual settlements will appear here.
                                      </p>
                                    ) : (
                                      <div className="divide-y divide-slate-100">
                                        {loanRepayments.map((rep) => (
                                          <div key={rep.id} className="py-1.5 flex items-center justify-between text-[11px]">
                                            <span>
                                              <strong>{rep.repayment_date}</strong> • {rep.source.replace(/_/g, " ")}
                                              {rep.payment_reference ? ` (${rep.payment_reference})` : ""}
                                            </span>
                                            <span className="font-bold text-emerald-700">{formatNgn(rep.amount)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 5: DEDUCTIONS & CONFIGURABLE STATUTORY TEMPLATES                 */}
      {/* ==================================================================== */}
      {activeTab === "deductions" && bundle && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-base font-extrabold text-[#0A2558]">Statutory, Voluntary &amp; Authorized Deductions</h2>
              <p className="text-xs text-slate-500">
                Recurring and one-time employee deductions plus configurable Nigerian statutory templates evaluated during payroll generation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                Statutory Templates ({bundle.rules.filter((r) => r.is_active).length} Active)
              </button>
              {perms.manage_deductions && (
                <button
                  type="button"
                  onClick={() => setShowDeductionModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Deduction Schedule
                </button>
              )}
            </div>
          </div>

          {/* Configurable Nigerian Statutory Templates Readiness Strip (Strictly Preserves Disabled Default) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#0A2558]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Configurable Nigerian Statutory Payroll Templates
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">
                Templates remain disabled until Management &amp; Finance validate official statutory rates
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {bundle.rules.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-bold text-slate-700 truncate">{r.rule_code}</span>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                        r.is_active
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : "bg-slate-100 text-slate-500 border-slate-200"
                      }`}
                    >
                      {r.is_active ? "ACTIVE" : "DISABLED"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-900">{r.rule_name}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Category: {r.rule_category.replace(/_/g, " ")} • Applies: {r.applies_to.replace(/_/g, " ")}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-slate-500">
                Employee Deduction Schedules ({filteredDeductions.length} of {bundle.deductions.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={dedSearch}
                    onChange={(e) => setDedSearch(e.target.value)}
                    placeholder="Search staff or deduction..."
                    className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
                  />
                </div>
                <select
                  aria-label="Filter deductions by type"
                  value={dedTypeFilter}
                  onChange={(e) => setDedTypeFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Types</option>
                  <option value="statutory">Statutory</option>
                  <option value="voluntary">Voluntary</option>
                  <option value="loan_repayment">Loan Repayment</option>
                  <option value="other_authorized">Other Authorized</option>
                </select>
                <select
                  aria-label="Filter deductions by schedule"
                  value={dedScheduleFilter}
                  onChange={(e) => setDedScheduleFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Schedules</option>
                  <option value="recurring_monthly">Recurring Monthly</option>
                  <option value="one_time">One-Time</option>
                </select>
                <select
                  aria-label="Filter deductions by active status"
                  value={dedStatusFilter}
                  onChange={(e) => setDedStatusFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Deduction &amp; Schedule</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Payroll Impact</th>
                    <th className="px-4 py-3">Effective Period</th>
                    <th className="px-4 py-3">Status</th>
                    {perms.manage_deductions && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDeductions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        {bundle.deductions.length === 0
                          ? "No individual employee deductions configured. Active statutory payroll rules & loan repayments apply automatically."
                          : "No deduction schedules match your current filters."}
                      </td>
                    </tr>
                  ) : (
                    filteredDeductions.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-bold text-slate-900">{d.staff?.full_name || "Staff"}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{d.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {d.schedule_type.replace(/_/g, " ")}
                            {d.authorization_notes ? ` • ${d.authorization_notes}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                            {d.deduction_type.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-amber-900">
                          {d.calculation_mode === "fixed_amount"
                            ? formatNgn(d.amount)
                            : `${d.percentage_rate}% of ${d.calculation_mode === "percentage_of_basic" ? "Basic" : "Gross"}`}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {d.effective_from} {d.effective_to ? `→ ${d.effective_to}` : "onwards"}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${d.is_active ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"}`}>
                            {d.is_active ? "ACTIVE" : "INACTIVE"}
                          </span>
                        </td>
                        {perms.manage_deductions && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                await toggleStaffDeductionActive(profile, d.id, !d.is_active);
                                await loadFinanceData();
                              }}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {d.is_active ? "Deactivate" : "Reactivate"}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 6: HR FINANCIAL REPORTING                                        */}
      {/* ==================================================================== */}
      {activeTab === "finance-reports" && bundle && summary && (
        <HrFinancialReportsView
          bundle={bundle}
          summary={summary}
          perms={perms}
          onExportCsv={handleExportFinanceCsv}
        />
      )}

      {/* Consequential Action Confirmation Modal */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  pendingConfirm.tone === "danger"
                    ? "bg-red-50 border-red-200 text-red-600"
                    : pendingConfirm.tone === "amber"
                    ? "bg-amber-50 border-amber-200 text-amber-700"
                    : "bg-blue-50 border-blue-200 text-[#0A2558]"
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">{pendingConfirm.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {pendingConfirm.message}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 text-xs">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingConfirm(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const fn = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  await fn();
                }}
                className={`rounded-xl px-4 py-2 font-bold text-white disabled:opacity-50 cursor-pointer ${
                  pendingConfirm.tone === "danger"
                    ? "bg-red-700 hover:bg-red-800"
                    : pendingConfirm.tone === "amber"
                    ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
                    : "bg-[#0A2558] hover:bg-[#061738]"
                }`}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODALS                                                               */}
      {/* ==================================================================== */}

      {/* Salary Structure Modal */}
      {showStructModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Create Salary Structure</h3>
            <form onSubmit={handleSaveStructure} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Code *</label>
                  <input required value={structForm.code} onChange={(e) => setStructForm({ ...structForm, code: e.target.value })} placeholder="GRD-01" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Name *</label>
                  <input required value={structForm.name} onChange={(e) => setStructForm({ ...structForm, name: e.target.value })} placeholder="Operations Officer" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-semibold text-slate-700">Basic (₦) *</label>
                  <input type="number" min="0" step="0.01" required value={structForm.default_basic_salary} onChange={(e) => setStructForm({ ...structForm, default_basic_salary: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Housing (₦)</label>
                  <input type="number" min="0" step="0.01" value={structForm.default_housing_allowance} onChange={(e) => setStructForm({ ...structForm, default_housing_allowance: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Transport (₦)</label>
                  <input type="number" min="0" step="0.01" value={structForm.default_transport_allowance} onChange={(e) => setStructForm({ ...structForm, default_transport_allowance: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowStructModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white disabled:opacity-50">Save Structure</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Compensation Modal */}
      {showCompModal && bundle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-bold text-slate-900">Set / Revise Employee Compensation</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Previous compensation is closed automatically and preserved in compensation history.</p>
            <form onSubmit={handleSaveComp} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Staff Member *</label>
                <select required value={compForm.staff_id} onChange={(e) => setCompForm({ ...compForm, staff_id: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                  <option value="">Select staff member…</option>
                  {staffList.filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name} ({getRoleTitle(s.role)})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Salary Structure (Optional)</label>
                  <select
                    value={compForm.structure_id}
                    onChange={(e) => {
                      const st = bundle.salaryStructures.find((x) => x.id === e.target.value);
                      setCompForm({
                        ...compForm,
                        structure_id: e.target.value,
                        ...(st
                          ? {
                              basic_salary: String(st.default_basic_salary),
                              housing_allowance: String(st.default_housing_allowance),
                              transport_allowance: String(st.default_transport_allowance),
                            }
                          : {}),
                      });
                    }}
                    className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3"
                  >
                    <option value="">Custom Remuneration</option>
                    {bundle.salaryStructures.map((st) => (
                      <option key={st.id} value={st.id}>{st.code} — {st.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Effective From *</label>
                  <input type="date" required value={compForm.effective_from} onChange={(e) => setCompForm({ ...compForm, effective_from: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-semibold text-slate-700">Basic Salary (₦) *</label>
                  <input type="number" min="0" step="0.01" required value={compForm.basic_salary} onChange={(e) => setCompForm({ ...compForm, basic_salary: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Housing (₦)</label>
                  <input type="number" min="0" step="0.01" value={compForm.housing_allowance} onChange={(e) => setCompForm({ ...compForm, housing_allowance: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Transport (₦)</label>
                  <input type="number" min="0" step="0.01" value={compForm.transport_allowance} onChange={(e) => setCompForm({ ...compForm, transport_allowance: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-2.5" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Other Allowance Label</label>
                  <input value={compForm.other_allowance_name} onChange={(e) => setCompForm({ ...compForm, other_allowance_name: e.target.value })} placeholder="e.g. Utility / Data Allowance" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Other Allowance (₦)</label>
                  <input type="number" min="0" step="0.01" value={compForm.other_allowance_amount} onChange={(e) => setCompForm({ ...compForm, other_allowance_amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Change Reason / Review Note</label>
                <input value={compForm.change_reason} onChange={(e) => setCompForm({ ...compForm, change_reason: e.target.value })} placeholder="e.g. Annual review, promotion, initial onboarding" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowCompModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white disabled:opacity-50">Save Compensation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Draft Payroll Run Modal */}
      {showRunModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Prepare Monthly Payroll Run</h3>
            <form onSubmit={handleCreatePayrollRun} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Year *</label>
                  <input type="number" min="2024" max="2040" required value={runForm.period_year} onChange={(e) => setRunForm({ ...runForm, period_year: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Month (1-12) *</label>
                  <input type="number" min="1" max="12" required value={runForm.period_month} onChange={(e) => setRunForm({ ...runForm, period_month: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Title *</label>
                <input required value={runForm.title} onChange={(e) => setRunForm({ ...runForm, title: e.target.value })} placeholder="December 2026 Staff Payroll" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Target Pay Date *</label>
                <input type="date" required value={runForm.pay_date} onChange={(e) => setRunForm({ ...runForm, pay_date: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowRunModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white disabled:opacity-50">Generate Draft</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Payroll Payment Modal */}
      {payRunModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Confirm Payroll Payment — {payRunModal.period_label}</h3>
            <p className="text-[11px] text-slate-500 mt-1">
              Net Disbursement: <strong>{formatNgn(payRunModal.total_net_pay)}</strong>. Confirming records ONE expense in Finance, updates payslips to PAID, and applies payroll loan repayments.
            </p>
            <form onSubmit={handleConfirmRunPayment} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Payment / Transfer Reference *</label>
                <input required value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} placeholder="BANK-TRX-2026-12-001" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Method</label>
                  <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Payment Date *</label>
                  <input type="date" required value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setPayRunModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50">Confirm PAID</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Configurable Nigerian Payroll Rules Modal */}
      {showRulesModal && bundle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Configurable Nigerian Payroll &amp; Statutory Rules</h3>
                <p className="text-[11px] text-slate-500">No hardcoded unverified rates. Only active rules verified by Super Admin are applied to payroll runs.</p>
              </div>
              <button type="button" onClick={() => { setShowRulesModal(false); setEditingRule(null); }} className="text-slate-400 hover:text-slate-700 font-bold">✕</button>
            </div>

            {editingRule ? (
              <form onSubmit={handleSaveRule} className="space-y-3 text-xs">
                <p className="font-bold text-[#0A2558]">{editingRule.rule_name} ({editingRule.rule_code})</p>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 font-semibold">
                    <input type="checkbox" checked={ruleActive} onChange={(e) => setRuleActive(e.target.checked)} />
                    Enable Rule in Payroll Calculations
                  </label>
                  <div>
                    <label className="font-semibold mr-2">Effective From:</label>
                    <input type="date" value={ruleEffective} onChange={(e) => setRuleEffective(e.target.value)} className="h-8 rounded-lg border border-slate-200 px-2" />
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Statutory / Policy Reference</label>
                  <input value={ruleRefText} onChange={(e) => setRuleRefText(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Rule JSON Configuration (Rates / Bands)</label>
                  <textarea rows={8} value={ruleConfigText} onChange={(e) => setRuleConfigText(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 font-mono text-[11px]" />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingRule(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Back</button>
                  <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Save Rule</button>
                </div>
              </form>
            ) : (
              <div className="space-y-2.5 text-xs">
                {bundle.rules.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 p-3.5 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{r.rule_name}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.is_active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>
                          {r.is_active ? "ACTIVE" : "DISABLED"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{r.statutory_reference || r.notes}</p>
                      <pre className="mt-2 rounded bg-slate-50 p-2 font-mono text-[10px] text-slate-600 overflow-x-auto">{JSON.stringify(r.config_json)}</pre>
                    </div>
                    {perms.configure_payroll_rules && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRule(r);
                          setRuleActive(r.is_active);
                          setRuleEffective(r.effective_from);
                          setRuleRefText(r.statutory_reference || "");
                          setRuleConfigText(JSON.stringify(r.config_json, null, 2));
                        }}
                        className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-[#0A2558] hover:bg-slate-50"
                      >
                        Configure
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Grant Benefit Modal */}
      {showBenefitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Record Staff Benefit / Welfare / Bonus</h3>
            <form onSubmit={handleCreateBenefit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Employee *</label>
                <select required value={benefitForm.staff_id} onChange={(e) => setBenefitForm({ ...benefitForm, staff_id: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                  <option value="">Select staff…</option>
                  {staffList.filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Category</label>
                  <select value={benefitForm.category} onChange={(e) => setBenefitForm({ ...benefitForm, category: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="bonus">Bonus</option>
                    <option value="welfare_allowance">Welfare Allowance</option>
                    <option value="medical_benefit">Medical Benefit</option>
                    <option value="commission">Commission</option>
                    <option value="reimbursement">Reimbursement</option>
                    <option value="other_benefit">Other Benefit</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Amount (₦) *</label>
                  <input type="number" min="1" step="0.01" required value={benefitForm.amount} onChange={(e) => setBenefitForm({ ...benefitForm, amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Title *</label>
                <input required value={benefitForm.title} onChange={(e) => setBenefitForm({ ...benefitForm, title: e.target.value })} placeholder="Q4 Performance Bonus / HMO Allowance" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowBenefitModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Submit for Approval</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Benefit Modal */}
      {payBenefitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Confirm Payment — {payBenefitModal.title}</h3>
            <p className="text-[11px] text-slate-500 mt-1">Amount: <strong>{formatNgn(payBenefitModal.amount)}</strong> (Posts ONE Finance Expense entry).</p>
            <form onSubmit={handleConfirmBenefitPayment} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Payment Reference *</label>
                <input required value={benefitPayForm.reference} onChange={(e) => setBenefitPayForm({ ...benefitPayForm, reference: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Method</label>
                  <select value={benefitPayForm.method} onChange={(e) => setBenefitPayForm({ ...benefitPayForm, method: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Petty Cash</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Date *</label>
                  <input type="date" required value={benefitPayForm.date} onChange={(e) => setBenefitPayForm({ ...benefitPayForm, date: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setPayBenefitModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white">Confirm PAID</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Decide Loan Modal */}
      {decideLoanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Review Loan — {decideLoanModal.loan_number}</h3>
            <p className="text-[11px] text-slate-500 mt-1">Applicant: {decideLoanModal.staff?.full_name} • Requested: {formatNgn(decideLoanModal.requested_amount)}</p>
            <form onSubmit={handleDecideLoan} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Decision</label>
                <select value={loanDecideForm.decision} onChange={(e) => setLoanDecideForm({ ...loanDecideForm, decision: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                  <option value="approved">Approve (Pending Finance Disbursement)</option>
                  <option value="rejected">Reject</option>
                </select>
              </div>
              {loanDecideForm.decision === "approved" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-700">Approved Amount (₦) *</label>
                    <input type="number" min="1" max={decideLoanModal.requested_amount} step="0.01" required value={loanDecideForm.approved_amount} onChange={(e) => setLoanDecideForm({ ...loanDecideForm, approved_amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700">Tenure (Months) *</label>
                    <input type="number" min="1" max="60" required value={loanDecideForm.tenure_months} onChange={(e) => setLoanDecideForm({ ...loanDecideForm, tenure_months: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                  </div>
                </div>
              )}
              <div>
                <label className="font-semibold text-slate-700">Reviewer Comment</label>
                <input value={loanDecideForm.comment} onChange={(e) => setLoanDecideForm({ ...loanDecideForm, comment: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setDecideLoanModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Submit Decision</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Disburse Loan Modal */}
      {disburseLoanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Disburse Loan — {disburseLoanModal.loan_number}</h3>
            <p className="text-[11px] text-slate-500 mt-1">Approved Amount: <strong>{formatNgn(disburseLoanModal.approved_amount)}</strong>. Posts ONE Finance Expense entry.</p>
            <form onSubmit={handleDisburseLoan} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Disbursement Reference *</label>
                <input required value={disburseForm.reference} onChange={(e) => setDisburseForm({ ...disburseForm, reference: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Method</label>
                  <select value={disburseForm.method} onChange={(e) => setDisburseForm({ ...disburseForm, method: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Date *</label>
                  <input type="date" required value={disburseForm.date} onChange={(e) => setDisburseForm({ ...disburseForm, date: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setDisburseLoanModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white">Confirm Disbursement</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Early Repayment / Full Settlement Modal */}
      {repayLoanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Record Early Repayment / Settlement</h3>
            <p className="text-[11px] text-slate-500 mt-1">Loan {repayLoanModal.loan_number} • Outstanding: <strong>{formatNgn(repayLoanModal.outstanding_balance)}</strong></p>
            <form onSubmit={handleRecordRepayment} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Repayment Type</label>
                  <select value={repayForm.source} onChange={(e) => setRepayForm({ ...repayForm, source: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="manual_early_repayment">Partial Early Repayment</option>
                    <option value="full_settlement">Full Settlement</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Amount (₦) *</label>
                  <input type="number" min="1" max={repayLoanModal.outstanding_balance} step="0.01" required value={repayForm.amount} onChange={(e) => setRepayForm({ ...repayForm, amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Payment Reference</label>
                <input value={repayForm.reference} onChange={(e) => setRepayForm({ ...repayForm, reference: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setRepayLoanModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Record Repayment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Deduction Modal */}
      {showDeductionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Schedule Staff Deduction</h3>
            <form onSubmit={handleCreateDeduction} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Employee *</label>
                <select required value={dedForm.staff_id} onChange={(e) => setDedForm({ ...dedForm, staff_id: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                  <option value="">Select staff…</option>
                  {staffList.filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Category</label>
                  <select value={dedForm.deduction_type} onChange={(e) => setDedForm({ ...dedForm, deduction_type: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="voluntary">Voluntary</option>
                    <option value="statutory">Statutory</option>
                    <option value="other_authorized">Other Authorized</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Mode</label>
                  <select value={dedForm.calculation_mode} onChange={(e) => setDedForm({ ...dedForm, calculation_mode: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                    <option value="fixed_amount">Fixed Amount (₦)</option>
                    <option value="percentage_of_basic">% of Basic</option>
                    <option value="percentage_of_gross">% of Gross</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Deduction Name *</label>
                <input required value={dedForm.name} onChange={(e) => setDedForm({ ...dedForm, name: e.target.value })} placeholder="Cooperative Thrift / Authorized Deduction" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                {dedForm.calculation_mode === "fixed_amount" ? (
                  <div>
                    <label className="font-semibold text-slate-700">Amount (₦) *</label>
                    <input type="number" min="1" step="0.01" required value={dedForm.amount} onChange={(e) => setDedForm({ ...dedForm, amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                  </div>
                ) : (
                  <div>
                    <label className="font-semibold text-slate-700">Rate (%) *</label>
                    <input type="number" min="0.1" max="100" step="0.01" required value={dedForm.percentage_rate} onChange={(e) => setDedForm({ ...dedForm, percentage_rate: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                  </div>
                )}
                <div>
                  <label className="font-semibold text-slate-700">Effective From *</label>
                  <input type="date" required value={dedForm.effective_from} onChange={(e) => setDedForm({ ...dedForm, effective_from: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowDeductionModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Save Deduction</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
