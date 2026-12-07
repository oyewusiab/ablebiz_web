import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  Filter,
  Search,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import type { HrRolePermissionMatrixEntry } from "../../lib/hrPermissions";
import {
  formatNgn,
  roundMoney,
  type HrFinancialSummary,
} from "../../lib/hrFinanceEngine";
import type { HrFinanceWorkspaceBundle } from "../../lib/hrFinanceService";

interface HrFinancialReportsViewProps {
  bundle: HrFinanceWorkspaceBundle;
  summary: HrFinancialSummary;
  perms: HrRolePermissionMatrixEntry;
  onExportCsv: () => void;
}

/**
 * Comprehensive HR Financial Reports & Finance Reconciliation View (Phase 2.7).
 * All figures are calculated deterministically from live database records.
 */
export function HrFinancialReportsView({
  bundle,
  summary,
  perms,
  onExportCsv,
}: HrFinancialReportsViewProps) {
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [empSearch, setEmpSearch] = useState<string>("");

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    bundle.payrollRuns.forEach((r) => set.add(String(r.period_year)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [bundle.payrollRuns]);

  const filteredRuns = useMemo(() => {
    return bundle.payrollRuns.filter(
      (r) => yearFilter === "all" || String(r.period_year) === yearFilter
    );
  }, [bundle.payrollRuns, yearFilter]);

  const maxPeriodGross = useMemo(() => {
    return Math.max(
      1,
      ...filteredRuns
        .filter((r) => r.status !== "cancelled")
        .map((r) => Number(r.total_gross || 0))
    );
  }, [filteredRuns]);

  // Payroll aggregated by employee across filtered non-cancelled runs
  const payrollByEmployee = useMemo(() => {
    const runIds = new Set(
      filteredRuns.filter((r) => r.status !== "cancelled").map((r) => r.id)
    );
    const map = new Map<
      string,
      {
        staffId: string;
        name: string;
        department: string;
        runsCount: number;
        totalGross: number;
        totalDeductions: number;
        totalNet: number;
      }
    >();

    for (const item of bundle.payrollItems) {
      if (!item.is_included || !runIds.has(item.payroll_run_id)) continue;
      const existing = map.get(item.staff_id) || {
        staffId: item.staff_id,
        name: item.staff?.full_name || "Staff Member",
        department: item.staff?.department || "Operations",
        runsCount: 0,
        totalGross: 0,
        totalDeductions: 0,
        totalNet: 0,
      };
      existing.runsCount += 1;
      existing.totalGross = roundMoney(existing.totalGross + Number(item.gross_pay || 0));
      existing.totalDeductions = roundMoney(
        existing.totalDeductions + Number(item.total_deductions || 0)
      );
      existing.totalNet = roundMoney(existing.totalNet + Number(item.net_pay || 0));
      map.set(item.staff_id, existing);
    }

    const q = empSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter(
        (e) =>
          !q ||
          e.name.toLowerCase().includes(q) ||
          e.department.toLowerCase().includes(q)
      )
      .sort((a, b) => b.totalGross - a.totalGross);
  }, [bundle.payrollItems, filteredRuns, empSearch]);

  // Benefits & Reimbursements by Category
  const benefitCategoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { category: string; totalCount: number; paidTotal: number; approvedUnpaidTotal: number; pendingTotal: number }
    >();
    for (const b of bundle.benefits) {
      if (b.status === "rejected" || b.status === "cancelled") continue;
      const entry = map.get(b.category) || {
        category: b.category,
        totalCount: 0,
        paidTotal: 0,
        approvedUnpaidTotal: 0,
        pendingTotal: 0,
      };
      entry.totalCount += 1;
      const amt = Number(b.amount || 0);
      if (b.payment_status === "paid") {
        entry.paidTotal = roundMoney(entry.paidTotal + amt);
      } else if (b.status === "approved") {
        entry.approvedUnpaidTotal = roundMoney(entry.approvedUnpaidTotal + amt);
      } else if (b.status === "pending") {
        entry.pendingTotal = roundMoney(entry.pendingTotal + amt);
      }
      map.set(b.category, entry);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.paidTotal + b.approvedUnpaidTotal - (a.paidTotal + a.approvedUnpaidTotal)
    );
  }, [bundle.benefits]);

  const reimbursementPaidTotal = useMemo(
    () =>
      roundMoney(
        bundle.benefits
          .filter((b) => b.category === "reimbursement" && b.payment_status === "paid")
          .reduce((s, b) => s + Number(b.amount || 0), 0)
      ),
    [bundle.benefits]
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

  const approvedUndisbursedLoansTotal = useMemo(
    () =>
      roundMoney(
        bundle.loans
          .filter((l) => l.status === "approved")
          .reduce((s, l) => s + Number(l.approved_amount ?? l.requested_amount ?? 0), 0)
      ),
    [bundle.loans]
  );

  const totalDisbursedLoansPrincipal = useMemo(
    () =>
      roundMoney(
        bundle.loans
          .filter((l) => ["disbursed", "repaying", "settled"].includes(l.status))
          .reduce((s, l) => s + Number(l.approved_amount || 0), 0)
      ),
    [bundle.loans]
  );

  const totalLoansRepaid = useMemo(
    () =>
      roundMoney(
        bundle.loans
          .filter((l) => ["disbursed", "repaying", "settled"].includes(l.status))
          .reduce((s, l) => s + Number(l.total_repaid || 0), 0)
      ),
    [bundle.loans]
  );

  // Finance Integration / Reconciliation counts
  const financeReconciliation = useMemo(() => {
    const runsProjected = bundle.payrollRuns.filter((r) => Boolean(r.projected_expense_id)).length;
    const runsPosted = bundle.payrollRuns.filter((r) => Boolean(r.finance_expense_id)).length;
    const benefitsPosted = bundle.benefits.filter((b) => Boolean(b.finance_expense_id)).length;
    const loansPosted = bundle.loans.filter((l) => Boolean(l.finance_expense_id)).length;
    return { runsProjected, runsPosted, benefitsPosted, loansPosted };
  }, [bundle.payrollRuns, bundle.benefits, bundle.loans]);

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div>
          <h2 className="text-base font-extrabold text-[#0A2558]">
            HR Financial Reports &amp; Finance Reconciliation
          </h2>
          <p className="text-xs text-slate-500">
            Persisted payroll cost trends, employee remuneration breakdown, benefits/reimbursements, loan balances, deductions, liabilities, and Finance ledger sync.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              aria-label="Filter reports by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="bg-transparent font-bold text-slate-700 outline-none"
            >
              <option value="all">All Periods</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Year {yr}
                </option>
              ))}
            </select>
          </div>
          {perms.export_hr_financial_reports && (
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export HR Financial CSV
            </button>
          )}
        </div>
      </div>

      {/* Top Executive KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Total Paid Staff Cost
          </span>
          <p className="mt-2 text-xl font-extrabold text-[#0A2558]">
            {formatNgn(summary.totalStaffCostPaid)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Paid Gross ({formatNgn(summary.totalPaidGross)}) + Employer + Benefits
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Outstanding HR Liabilities
          </span>
          <p className="mt-2 text-xl font-extrabold text-amber-800">
            {formatNgn(
              roundMoney(
                summary.approvedUnpaidPayrollTotal +
                  approvedUnpaidBenefitsTotal +
                  approvedUndisbursedLoansTotal
              )
            )}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Unpaid payroll + unpaid benefits + undisbursed loans
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Reimbursement Spend (Paid)
          </span>
          <p className="mt-2 text-xl font-extrabold text-emerald-700">
            {formatNgn(reimbursementPaidTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            All direct paid benefits: {formatNgn(summary.totalDirectPaidBenefits)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Staff Loan Balances
          </span>
          <p className="mt-2 text-xl font-extrabold text-rose-700">
            {formatNgn(summary.outstandingStaffLoansTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Repaid: {formatNgn(totalLoansRepaid)} of {formatNgn(totalDisbursedLoansPrincipal)}
          </p>
        </div>
      </div>

      {/* 1. Payroll by Period & Visual Cost Trend */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#0A2558]" />
            Payroll by Period &amp; Cost Trend ({filteredRuns.length})
          </h3>
          <span className="text-[11px] text-slate-400">Actual persisted runs</span>
        </div>

        {filteredRuns.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No payroll runs found for the selected period filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Period</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Staff</th>
                  <th className="px-3 py-2.5 text-right">Gross</th>
                  <th className="px-3 py-2.5 text-right">Deductions</th>
                  <th className="px-3 py-2.5 text-right">Net Pay</th>
                  <th className="px-3 py-2.5 w-36">Cost Trend</th>
                  <th className="px-3 py-2.5">Finance Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRuns.map((run) => {
                  const pct = Math.min(
                    100,
                    Math.round((Number(run.total_gross || 0) / maxPeriodGross) * 100)
                  );
                  return (
                    <tr key={run.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{run.period_label}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[180px]">{run.title}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                          {run.status.replace(/_/g, " ")} • {run.payment_status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">{run.employee_count}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatNgn(run.total_gross)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-800">{formatNgn(run.total_deductions)}</td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-emerald-800">{formatNgn(run.total_net_pay)}</td>
                      <td className="px-3 py-2.5">
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              run.status === "paid"
                                ? "bg-emerald-600"
                                : run.status === "approved"
                                ? "bg-blue-600"
                                : "bg-slate-400"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">
                        {run.finance_expense_id ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Expense Posted
                          </span>
                        ) : run.projected_expense_id ? (
                          <span className="text-blue-700 font-semibold">Cash Flow Forecast</span>
                        ) : (
                          <span className="text-slate-400">Not Posted</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Payroll by Employee */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Payroll by Employee ({payrollByEmployee.length})
          </h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder="Filter employee or dept..."
              className="h-8 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#0A2558]"
            />
          </div>
        </div>
        {payrollByEmployee.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No employee payroll lines recorded for this period.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Employee</th>
                  <th className="px-3 py-2.5">Department</th>
                  <th className="px-3 py-2.5 text-right">Runs</th>
                  <th className="px-3 py-2.5 text-right">Cumulative Gross</th>
                  <th className="px-3 py-2.5 text-right">Cumulative Deductions</th>
                  <th className="px-3 py-2.5 text-right">Cumulative Net Pay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payrollByEmployee.map((e) => (
                  <tr key={e.staffId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-bold text-slate-900">{e.name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{e.department}</td>
                    <td className="px-3 py-2.5 text-right">{e.runsCount}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatNgn(e.totalGross)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-800">{formatNgn(e.totalDeductions)}</td>
                    <td className="px-3 py-2.5 text-right font-extrabold text-emerald-800">{formatNgn(e.totalNet)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Benefits/Reimbursements, Deductions & Finance Reconciliation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Benefits & Reimbursements by Category */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-2.5 text-xs">
          <h3 className="font-bold text-slate-900">Benefits &amp; Reimbursement Expenditure</h3>
          {benefitCategoryBreakdown.length === 0 ? (
            <p className="py-4 text-slate-400">No active benefit or reimbursement records yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {benefitCategoryBreakdown.map((cat) => (
                <div key={cat.category} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold capitalize text-slate-800">
                      {cat.category.replace(/_/g, " ")}
                    </span>
                    <p className="text-[10px] text-slate-400">
                      {cat.totalCount} item(s) • Unpaid: {formatNgn(cat.approvedUnpaidTotal)}
                    </p>
                  </div>
                  <span className="font-extrabold text-emerald-800">{formatNgn(cat.paidTotal)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Deduction Summaries */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-2.5 text-xs">
          <h3 className="font-bold text-slate-900">Deduction Summaries (Paid Runs)</h3>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Statutory Withheld</span>
            <span className="font-bold text-amber-800">{formatNgn(summary.totalStatutoryDeductions)}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Voluntary Deductions</span>
            <span className="font-bold text-amber-800">{formatNgn(summary.totalVoluntaryDeductions)}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Payroll Loan Repayments</span>
            <span className="font-bold text-emerald-700">{formatNgn(summary.totalLoanPayrollDeductions)}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Employer Contributions</span>
            <span className="font-bold text-[#0A2558]">{formatNgn(summary.totalPaidEmployerContrib)}</span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-slate-600">Active Statutory Templates</span>
            <span className="font-bold text-slate-800">
              {bundle.rules.filter((r) => r.is_active).length} / {bundle.rules.length}
            </span>
          </div>
        </div>

        {/* Finance Integration & Reconciliation */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-2.5 text-xs">
          <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Finance Integration &amp; Reconciliation
          </h3>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Payroll Runs in Cash Flow Forecast</span>
            <span className="font-bold">{financeReconciliation.runsProjected}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Payroll Runs Posted to Expenses</span>
            <span className="font-bold text-emerald-700">{financeReconciliation.runsPosted}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Benefits / Claims Posted to Expenses</span>
            <span className="font-bold text-emerald-700">{financeReconciliation.benefitsPosted}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-slate-100">
            <span className="text-slate-600">Disbursed Loans Posted to Expenses</span>
            <span className="font-bold text-emerald-700">{financeReconciliation.loansPosted}</span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-slate-600">Approved Unpaid Liability</span>
            <span className="font-extrabold text-amber-800">
              {formatNgn(roundMoney(summary.approvedUnpaidPayrollTotal + approvedUnpaidBenefitsTotal))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
