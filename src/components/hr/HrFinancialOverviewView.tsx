import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Gift,
  History,
  MinusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { StaffProfile } from "../../auth/AuthContext";
import type { HrManagementTab, HrRolePermissionMatrixEntry } from "../../lib/hrPermissions";
import {
  formatNgn,
  roundMoney,
  type HrFinancialSummary,
} from "../../lib/hrFinanceEngine";
import type { HrFinanceWorkspaceBundle } from "../../lib/hrFinanceService";

interface HrFinancialOverviewViewProps {
  profile: StaffProfile;
  staffList: StaffProfile[];
  bundle: HrFinanceWorkspaceBundle;
  summary: HrFinancialSummary;
  perms: HrRolePermissionMatrixEntry;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab?: (tab: HrManagementTab) => void;
}

interface RecentFinancialEvent {
  id: string;
  timestamp: string;
  title: string;
  subtitle: string;
  amount: number | null;
  badge: string;
  tone: "emerald" | "amber" | "blue" | "slate" | "red";
  targetTab: HrManagementTab;
}

const TONE_BADGE: Record<RecentFinancialEvent["tone"], string> = {
  emerald: "bg-emerald-50 text-emerald-800 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  blue: "bg-blue-50 text-blue-800 border-blue-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
  red: "bg-red-50 text-red-700 border-red-200",
};

/**
 * Executive HR Financial Overview Landing Page (Phase 2.1).
 * Every figure is derived strictly from persisted Supabase records and deterministic
 * calculation services (zero hardcoded or invented figures).
 */
export function HrFinancialOverviewView({
  staffList,
  bundle,
  summary,
  perms,
  loading,
  onRefresh,
  onNavigateTab,
}: HrFinancialOverviewViewProps) {
  const latestActiveRun = useMemo(
    () => bundle.payrollRuns.find((r) => r.status !== "cancelled") || null,
    [bundle.payrollRuns]
  );

  const inReviewRuns = useMemo(
    () => bundle.payrollRuns.filter((r) => r.status === "in_review"),
    [bundle.payrollRuns]
  );
  const inReviewTotalNet = useMemo(
    () => roundMoney(inReviewRuns.reduce((s, r) => s + Number(r.total_net_pay || 0), 0)),
    [inReviewRuns]
  );

  const pendingBenefits = useMemo(
    () => bundle.benefits.filter((b) => b.status === "pending"),
    [bundle.benefits]
  );
  const pendingBenefitsTotal = useMemo(
    () => roundMoney(pendingBenefits.reduce((s, b) => s + Number(b.amount || 0), 0)),
    [pendingBenefits]
  );

  const approvedUnpaidBenefitsTotal = useMemo(
    () =>
      roundMoney(
        bundle.benefits
          .filter((b) => b.status === "approved" && b.payment_status === "unpaid")
          .reduce((s, b) => s + Number(b.amount || 0), 0)
      ),
    [bundle.benefits]
  );

  const activeDeductions = useMemo(
    () => bundle.deductions.filter((d) => d.is_active),
    [bundle.deductions]
  );
  const activeFixedDeductionsTotal = useMemo(
    () =>
      roundMoney(
        activeDeductions
          .filter((d) => d.calculation_mode === "fixed_amount")
          .reduce((s, d) => s + Number(d.amount || 0), 0)
      ),
    [activeDeductions]
  );

  const activeStaffWithoutComp = useMemo(() => {
    const compStaffIds = new Set(
      bundle.compensations.filter((c) => c.is_current).map((c) => c.staff_id)
    );
    return staffList.filter((s) => s.is_active && !compStaffIds.has(s.id));
  }, [bundle.compensations, staffList]);

  const overdueLoans = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const thirtyFiveDaysAgo = new Date(Date.now() - 35 * 86400 * 1000).toISOString().slice(0, 10);
    return bundle.loans.filter((loan) => {
      if (!["disbursed", "repaying"].includes(loan.status)) return false;
      if (Number(loan.outstanding_balance || 0) <= 0) return false;
      if (!loan.repayment_start_date || loan.repayment_start_date > todayIso) return false;
      const loanRepayments = bundle.loanRepayments.filter((r) => r.loan_id === loan.id);
      if (loanRepayments.length === 0) return loan.repayment_start_date <= thirtyFiveDaysAgo;
      const latestDate = loanRepayments.reduce(
        (max, r) => (r.repayment_date > max ? r.repayment_date : max),
        ""
      );
      return latestDate < thirtyFiveDaysAgo;
    });
  }, [bundle.loans, bundle.loanRepayments]);

  const activeRulesCount = useMemo(
    () => bundle.rules.filter((r) => r.is_active).length,
    [bundle.rules]
  );

  const totalOutstandingLiabilities = roundMoney(
    summary.approvedUnpaidPayrollTotal + approvedUnpaidBenefitsTotal
  );

  // Build real persisted recent financial activity feed (zero fake events)
  const recentActivity = useMemo<RecentFinancialEvent[]>(() => {
    const events: RecentFinancialEvent[] = [];

    for (const run of bundle.payrollRuns.slice(0, 5)) {
      const ts = run.paid_at || run.approved_at || run.submitted_at || run.created_at || "";
      if (!ts) continue;
      events.push({
        id: `run-${run.id}`,
        timestamp: ts,
        title: `Payroll Run: ${run.period_label}`,
        subtitle: `${run.title} • ${run.employee_count} staff • Payment: ${run.payment_status}`,
        amount: run.total_net_pay,
        badge: run.status.replace(/_/g, " "),
        tone:
          run.status === "paid"
            ? "emerald"
            : run.status === "approved"
            ? "blue"
            : run.status === "in_review"
            ? "amber"
            : run.status === "cancelled"
            ? "red"
            : "slate",
        targetTab: "payroll",
      });
    }

    for (const loan of bundle.loans.slice(0, 5)) {
      const ts = loan.disbursed_at || loan.reviewed_at || loan.created_at || "";
      if (!ts) continue;
      events.push({
        id: `loan-${loan.id}`,
        timestamp: ts,
        title: `${loan.loan_number} (${loan.loan_type.replace(/_/g, " ")})`,
        subtitle: `${loan.staff?.full_name || "Staff"} • Outstanding: ${formatNgn(loan.outstanding_balance)}`,
        amount: loan.approved_amount ?? loan.requested_amount,
        badge: loan.status,
        tone:
          loan.status === "settled"
            ? "emerald"
            : loan.status === "pending"
            ? "amber"
            : loan.status === "rejected"
            ? "red"
            : "blue",
        targetTab: "loans",
      });
    }

    for (const b of bundle.benefits.slice(0, 5)) {
      const ts = b.paid_at || b.reviewed_at || b.created_at || "";
      if (!ts) continue;
      events.push({
        id: `ben-${b.id}`,
        timestamp: ts,
        title: `${b.category.replace(/_/g, " ")}: ${b.title}`,
        subtitle: `${b.staff?.full_name || "Staff"} • Payment: ${b.payment_status}`,
        amount: b.amount,
        badge: b.status,
        tone:
          b.payment_status === "paid"
            ? "emerald"
            : b.status === "pending"
            ? "amber"
            : b.status === "rejected"
            ? "red"
            : "blue",
        targetTab: "benefits",
      });
    }

    for (const c of bundle.compensations.slice(0, 4)) {
      const ts = c.created_at || c.effective_from;
      if (!ts) continue;
      events.push({
        id: `comp-${c.id}`,
        timestamp: ts,
        title: `Compensation ${c.is_current ? "Active" : "Revised"}: ${c.staff?.full_name || "Staff"}`,
        subtitle: `Effective ${c.effective_from}${c.change_reason ? ` • ${c.change_reason}` : ""}`,
        amount: c.monthly_gross,
        badge: c.is_current ? "current" : "history",
        tone: c.is_current ? "blue" : "slate",
        targetTab: "compensation",
      });
    }

    return events
      .sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""))
      .slice(0, 8);
  }, [bundle.payrollRuns, bundle.loans, bundle.benefits, bundle.compensations]);

  const payrollStepIndex = !latestActiveRun
    ? 0
    : latestActiveRun.status === "draft"
    ? 1
    : latestActiveRun.status === "in_review"
    ? 2
    : latestActiveRun.status === "approved"
    ? 3
    : 4;

  const go = (tab: HrManagementTab) => {
    onNavigateTab?.(tab);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold text-[#0A2558]">
              HR Financial Management Overview
            </h2>
            <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0A2558]">
              Live Database Records
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Consolidated payroll obligations, pending maker-checker approvals, unpaid liabilities, staff loans, benefits, and Finance reconciliation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Data
          </button>
          {perms.prepare_payroll && (
            <button
              type="button"
              onClick={() => go("payroll")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] cursor-pointer"
            >
              <Calculator className="h-3.5 w-3.5" />
              Open Payroll Workspace
            </button>
          )}
        </div>
      </div>

      {/* Current Payroll Period & Stage Banner */}
      <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-[#0A2558] via-[#0d2e6d] to-[#061738] p-5 text-white shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
              Current Payroll Period &amp; Status
            </span>
            {latestActiveRun ? (
              <>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <h3 className="text-lg font-extrabold tracking-tight">
                    {latestActiveRun.period_label} — {latestActiveRun.title}
                  </h3>
                  <span className="rounded-full bg-white/15 border border-white/25 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                    {latestActiveRun.status.replace(/_/g, " ")}
                  </span>
                  {latestActiveRun.status === "approved" && latestActiveRun.payment_status === "unpaid" && (
                    <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-slate-950">
                      APPROVED • UNPAID
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-blue-100/90">
                  {latestActiveRun.employee_count} included employee(s) • Gross:{" "}
                  <strong className="text-white">{formatNgn(latestActiveRun.total_gross)}</strong> •
                  Deductions:{" "}
                  <strong className="text-amber-200">{formatNgn(latestActiveRun.total_deductions)}</strong>{" "}
                  • Net Pay:{" "}
                  <strong className="text-emerald-300">{formatNgn(latestActiveRun.total_net_pay)}</strong>
                </p>
              </>
            ) : (
              <>
                <h3 className="mt-1 text-lg font-extrabold">No Monthly Payroll Run Created Yet</h3>
                <p className="mt-1 text-xs text-blue-100/85">
                  {summary.staffWithCompensationCount > 0
                    ? `${summary.staffWithCompensationCount} staff member(s) have active compensation configured (${formatNgn(summary.activeMonthlyPayrollCommitment)}/month gross). Ready to prepare your first monthly payroll run.`
                    : "Start by configuring salary structures and employee compensation records before creating a monthly payroll run."}
                </p>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => go(summary.staffWithCompensationCount === 0 ? "compensation" : "payroll")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
            >
              <span>
                {!latestActiveRun
                  ? summary.staffWithCompensationCount === 0
                    ? "Set Up Compensation"
                    : "Create Monthly Payroll Run"
                  : latestActiveRun.status === "in_review" && perms.approve_payroll
                  ? "Review & Approve Payroll"
                  : latestActiveRun.status === "approved" && perms.confirm_payroll_payment
                  ? "Confirm Payment & Post Expense"
                  : "Manage Payroll Run"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 4-Stage Visual Lifecycle Stepper */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 pt-4 border-t border-white/15 text-[11px]">
          {[
            { step: 1, label: "1. Draft Preparation" },
            { step: 2, label: "2. In Review (MD Sign-off)" },
            { step: 3, label: "3. Approved (Unpaid)" },
            { step: 4, label: "4. Paid & Posted to Finance" },
          ].map((s) => {
            const done = payrollStepIndex > s.step;
            const current = payrollStepIndex === s.step;
            return (
              <div
                key={s.step}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 border ${
                  current
                    ? "bg-amber-400/20 border-amber-300/60 text-amber-200 font-bold"
                    : done
                    ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-200 font-semibold"
                    : "bg-white/5 border-white/10 text-blue-200/70"
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                ) : (
                  <Clock className="h-3.5 w-3.5 shrink-0 opacity-80" />
                )}
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Primary KPI Grid (All Live Persisted Numbers) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => go("compensation")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-[#0A2558]/40 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Monthly Payroll
            </span>
            <Banknote className="h-4 w-4 text-[#0A2558]" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-[#0A2558]">
            {formatNgn(summary.activeMonthlyPayrollCommitment)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.staffWithCompensationCount} staff with active compensation
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("payroll")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-amber-400 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Awaiting Approval
            </span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-amber-800">
            {formatNgn(inReviewTotalNet)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {inReviewRuns.length} payroll run(s) in review
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("payroll")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-blue-400 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Approved &amp; Unpaid Payroll
            </span>
            <CreditCard className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-blue-900">
            {formatNgn(summary.approvedUnpaidPayrollTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.approvedUnpaidRunsCount} run(s) pending Finance payout
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("loans")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-rose-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Outstanding Staff Loans
            </span>
            <Wallet className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-rose-700">
            {formatNgn(summary.outstandingStaffLoansTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.activeLoansCount} active • {summary.pendingLoansCount} pending review
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("benefits")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-purple-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Pending Benefits &amp; Claims
            </span>
            <Gift className="h-4 w-4 text-purple-600" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-slate-900">
            {formatNgn(pendingBenefitsTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {pendingBenefits.length} pending • {summary.approvedUnpaidBenefitsCount} approved unpaid
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("deductions")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-amber-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Active Deductions
            </span>
            <MinusCircle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-slate-900">
            {activeDeductions.length} schedule{activeDeductions.length === 1 ? "" : "s"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Fixed: {formatNgn(activeFixedDeductionsTotal)} • {activeRulesCount} statutory rule(s) active
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("finance-reports")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-emerald-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Paid Staff Cost (Cumulative)
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-emerald-800">
            {formatNgn(summary.totalStaffCostPaid)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.totalPaidRuns} confirmed paid run(s)
          </p>
        </button>

        <button
          type="button"
          onClick={() => go("finance-reports")}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-slate-400 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Unpaid Obligations
            </span>
            <ShieldAlert className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-slate-900">
            {formatNgn(totalOutstandingLiabilities)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Approved unpaid payroll + unpaid benefits
          </p>
        </button>
      </div>

      {/* Alerts & Recent Financial Activity (2-Column Executive Grid) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Important Alerts & Upcoming Obligations */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Important Alerts &amp; Upcoming Obligations
            </h3>
            <span className="text-[11px] text-slate-400">Permission-Scoped</span>
          </div>

          <div className="space-y-2.5 text-xs">
            {summary.approvedUnpaidRunsCount > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                <div>
                  <p className="font-bold text-blue-950">
                    {summary.approvedUnpaidRunsCount} Approved Payroll Run(s) Awaiting Payout
                  </p>
                  <p className="text-[11px] text-blue-800">
                    Total payable liability: {formatNgn(summary.approvedUnpaidPayrollTotal)}. Approved payroll is never marked paid until Finance confirms bank transfer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("payroll")}
                  className="shrink-0 rounded-lg bg-[#0A2558] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#061738] cursor-pointer"
                >
                  Open Payroll
                </button>
              </div>
            )}

            {inReviewRuns.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <div>
                  <p className="font-bold text-amber-950">
                    {inReviewRuns.length} Payroll Run(s) Awaiting Managing Director Approval
                  </p>
                  <p className="text-[11px] text-amber-800">
                    Total net payroll submitted for review: {formatNgn(inReviewTotalNet)}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("payroll")}
                  className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Review
                </button>
              </div>
            )}

            {(summary.pendingLoansCount > 0 || summary.approvedAwaitingDisbursementLoansCount > 0) && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                <div>
                  <p className="font-bold text-slate-900">
                    Staff Loans Queue: {summary.pendingLoansCount} Pending •{" "}
                    {summary.approvedAwaitingDisbursementLoansCount} Ready for Disbursement
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Outstanding active loan portfolio: {formatNgn(summary.outstandingStaffLoansTotal)}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("loans")}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0A2558] hover:bg-slate-50 cursor-pointer"
                >
                  Open Loans
                </button>
              </div>
            )}

            {overdueLoans.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 p-3">
                <div>
                  <p className="font-bold text-red-900">
                    {overdueLoans.length} Active Loan(s) With Overdue Repayment Check
                  </p>
                  <p className="text-[11px] text-red-700">
                    Repayment start date passed with no recorded payment in the last 35 days.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("loans")}
                  className="shrink-0 rounded-lg bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-800 cursor-pointer"
                >
                  Inspect
                </button>
              </div>
            )}

            {(pendingBenefits.length > 0 || summary.approvedUnpaidBenefitsCount > 0) && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-purple-200 bg-purple-50/50 p-3">
                <div>
                  <p className="font-bold text-slate-900">
                    Benefits &amp; Claims: {pendingBenefits.length} Pending •{" "}
                    {summary.approvedUnpaidBenefitsCount} Approved Unpaid ({formatNgn(approvedUnpaidBenefitsTotal)})
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Review reimbursement claims or confirm approved Finance payouts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("benefits")}
                  className="shrink-0 rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-[11px] font-bold text-purple-900 hover:bg-purple-50 cursor-pointer"
                >
                  Review
                </button>
              </div>
            )}

            {activeStaffWithoutComp.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="font-bold text-slate-800">
                    {activeStaffWithoutComp.length} Active Staff Member(s) Without Compensation Record
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Configure compensation before generating the next monthly payroll run so all active employees are included.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => go("compensation")}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0A2558] hover:bg-slate-100 cursor-pointer"
                >
                  Configure
                </button>
              </div>
            )}

            {/* Statutory Rules Governance Notice (Always Visible for Transparency) */}
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-950">
                    Nigerian Statutory Payroll Templates ({activeRulesCount}/{bundle.rules.length} Active)
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    {activeRulesCount === 0
                      ? "All 4 statutory templates (PAYE, Pension, NHF, NHIS) are safely disabled until Management & Finance validate applicable statutory rates."
                      : `${activeRulesCount} statutory template(s) currently active for payroll calculation.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => go("deductions")}
                className="shrink-0 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                Inspect Rules
              </button>
            </div>
          </div>
        </div>

        {/* Recent Financial Activity */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-2">
              <History className="h-4 w-4 text-[#0A2558]" />
              Recent HR Financial Activity
            </h3>
            <span className="text-[11px] text-slate-400">
              {recentActivity.length} record{recentActivity.length === 1 ? "" : "s"}
            </span>
          </div>

          {recentActivity.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
              <History className="mx-auto h-7 w-7 text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-700">No HR financial activity recorded yet</p>
              <p className="mt-1 text-[11px] text-slate-500 max-w-sm mx-auto">
                Once compensation assignments, payroll runs, staff loans, or benefit claims are created, their persisted audit trail will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentActivity.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(item.targetTab)}
                  className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50/80 rounded-lg px-2 -mx-2 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {item.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${TONE_BADGE[item.tone]}`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                  </div>
                  <div className="text-right shrink-0">
                    {item.amount !== null && (
                      <p className="text-xs font-extrabold text-[#0A2558]">
                        {formatNgn(item.amount)}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-400">
                      {item.timestamp.slice(0, 10)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
