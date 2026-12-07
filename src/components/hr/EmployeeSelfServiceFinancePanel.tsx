import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  FileText,
  Gift,
  History,
  Lock,
  Plus,
  RefreshCw,
  Wallet,
} from "lucide-react";
import type { StaffProfile } from "../../auth/AuthContext";
import type { HrPortalTab } from "../../lib/hrPermissions";
import { formatNgn, type HrPayslip } from "../../lib/hrFinanceEngine";
import {
  applyForStaffLoan,
  cancelOwnFinancialRequest,
  fetchHrFinanceData,
  submitStaffBenefitOrClaim,
  type HrFinanceWorkspaceBundle,
} from "../../lib/hrFinanceService";
import { downloadPayslipPdf } from "../../lib/hrPayslipPdf";
import { HrSessionExpiredError, isAuthSessionError } from "../../lib/hrService";

interface Props {
  profile: StaffProfile;
  portalTab: HrPortalTab;
  onSessionExpired: () => void;
}

const BADGE_CLASS: Record<string, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-blue-50 text-blue-800 border-blue-200",
  unpaid: "bg-amber-50 text-amber-800 border-amber-200",
  scheduled_in_payroll: "bg-indigo-50 text-indigo-800 border-indigo-200",
  repaying: "bg-indigo-50 text-indigo-800 border-indigo-200",
  disbursed: "bg-purple-50 text-purple-800 border-purple-200",
  paid: "bg-emerald-50 text-emerald-800 border-emerald-200",
  settled: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  cancelled: "bg-slate-100 text-slate-500 border-slate-200",
};

/**
 * Employee Self-Service Financial Portal.
 * Strictly displays and acts on the authenticated employee's OWN financial records only
 * (enforced both in component filtering AND PostgreSQL Row-Level Security).
 */
export function EmployeeSelfServiceFinancePanel({
  profile,
  portalTab,
  onSessionExpired,
}: Props) {
  const [bundle, setBundle] = useState<HrFinanceWorkspaceBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedPayslip, setSelectedPayslip] = useState<HrPayslip | null>(null);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimForm, setClaimForm] = useState({
    title: "",
    amount: "",
    effective_date: new Date().toISOString().slice(0, 10),
    receipt_reference: "",
    description: "",
  });

  const [showLoanModal, setShowLoanModal] = useState(false);
  const [loanForm, setLoanForm] = useState({
    loan_type: "salary_advance" as "staff_loan" | "salary_advance",
    requested_amount: "",
    tenure_months: "1",
    reason: "",
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadSelfData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const data = await fetchHrFinanceData(profile, "self");
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setBundle(data);
    } catch (err: any) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (err instanceof HrSessionExpiredError || isAuthSessionError(err)) {
        onSessionExpired();
        return;
      }
      setError(err?.message || "Failed to load your financial records.");
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [profile, onSessionExpired]);

  useEffect(() => {
    loadSelfData();
  }, [loadSelfData]);

  // Strict own-record scoping (defense-in-depth over PostgreSQL RLS)
  const myCurrentComp = useMemo(
    () => (bundle?.compensations || []).find((c) => c.staff_id === profile.id && c.is_current) || null,
    [bundle?.compensations, profile.id]
  );
  const myCompHistory = useMemo(
    () => (bundle?.compensations || []).filter((c) => c.staff_id === profile.id),
    [bundle?.compensations, profile.id]
  );
  const myPayslips = useMemo(
    () => (bundle?.payslips || []).filter((p) => p.staff_id === profile.id),
    [bundle?.payslips, profile.id]
  );
  const myBenefits = useMemo(
    () => (bundle?.benefits || []).filter((b) => b.staff_id === profile.id),
    [bundle?.benefits, profile.id]
  );
  const myLoans = useMemo(
    () => (bundle?.loans || []).filter((l) => l.staff_id === profile.id),
    [bundle?.loans, profile.id]
  );
  const myRepayments = useMemo(
    () => (bundle?.loanRepayments || []).filter((r) => r.staff_id === profile.id),
    [bundle?.loanRepayments, profile.id]
  );
  const myDeductions = useMemo(
    () => (bundle?.deductions || []).filter((d) => d.staff_id === profile.id),
    [bundle?.deductions, profile.id]
  );

  const handleSubmitClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      await submitStaffBenefitOrClaim(profile, {
        staff_id: profile.id,
        category: "reimbursement",
        title: claimForm.title,
        amount: Number(claimForm.amount || 0),
        effective_date: claimForm.effective_date,
        receipt_reference: claimForm.receipt_reference,
        description: claimForm.description,
      });
      setSuccess("Your reimbursement request has been submitted for management approval.");
      setShowClaimModal(false);
      setClaimForm({ title: "", amount: "", effective_date: new Date().toISOString().slice(0, 10), receipt_reference: "", description: "" });
      await loadSelfData();
    } catch (err: any) {
      setError(err?.message || "Failed to submit reimbursement claim.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyLoan = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      await applyForStaffLoan(profile, {
        loan_type: loanForm.loan_type,
        requested_amount: Number(loanForm.requested_amount || 0),
        tenure_months: Number(loanForm.tenure_months || 1),
        reason: loanForm.reason,
      });
      setSuccess("Your loan/advance application has been submitted for management review.");
      setShowLoanModal(false);
      setLoanForm({ loan_type: "salary_advance", requested_amount: "", tenure_months: "1", reason: "" });
      await loadSelfData();
    } catch (err: any) {
      setError(err?.message || "Failed to submit loan/advance application.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPending = async (entityType: "loan" | "benefit", id: string) => {
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      await cancelOwnFinancialRequest(entityType, id);
      setSuccess("Pending application cancelled.");
      await loadSelfData();
    } catch (err: any) {
      setError(err?.message || "Could not cancel request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !bundle) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 animate-pulse space-y-3" aria-busy="true">
        <div className="h-4 w-48 rounded bg-slate-200" />
        <div className="h-24 w-full rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (bundle && !bundle.tablesReady) {
    return (
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-xs text-amber-950">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0" />
          <p>Employee financial self-service records are not enabled yet in this environment.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Confidentiality Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#0A2558] shrink-0" />
          <span>
            <strong>Private Self-Service Scope:</strong> You are viewing strictly your own financial records ({profile.full_name}). Access to other employees&apos; records is enforced and blocked at the database level.
          </span>
        </div>
        <button
          type="button"
          onClick={loadSelfData}
          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0A2558] hover:bg-blue-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          <div className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-red-600" /><span>{error}</span></div>
          <button type="button" onClick={() => setError("")} className="font-bold">✕</button>
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600" /><span>{success}</span></div>
          <button type="button" onClick={() => setSuccess("")} className="font-bold">✕</button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SELF-SERVICE TAB 1: MY COMPENSATION & PAYSLIPS                       */}
      {/* ==================================================================== */}
      {portalTab === "my-compensation" && (
        <div className="space-y-5">
          {/* Current Package */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[#0A2558]">My Current Compensation Package</h2>
                <p className="text-xs text-slate-500">Read-only authoritative remuneration record</p>
              </div>
              {myCurrentComp && (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-extrabold text-emerald-800">
                  Monthly Gross: {formatNgn(myCurrentComp.monthly_gross, myCurrentComp.currency)}
                </span>
              )}
            </div>

            {!myCurrentComp ? (
              <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
                No compensation structure has been assigned to your profile yet. Please contact HR Administration.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Basic Salary</span>
                  <p className="mt-1 font-extrabold text-slate-900">{formatNgn(myCurrentComp.basic_salary)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Housing Allowance</span>
                  <p className="mt-1 font-extrabold text-slate-900">{formatNgn(myCurrentComp.housing_allowance)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Transport Allowance</span>
                  <p className="mt-1 font-extrabold text-slate-900">{formatNgn(myCurrentComp.transport_allowance)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Other Allowances</span>
                  <p className="mt-1 font-extrabold text-slate-900">{formatNgn(myCurrentComp.other_allowances_total)}</p>
                </div>
              </div>
            )}
          </div>

          {/* My Payslips */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#0A2558]">My Payslips &amp; Payment History ({myPayslips.length})</h2>
              <p className="text-xs text-slate-500">Inspect itemized earnings, allowances, deductions, payment status, and download official PDF payslips.</p>
            </div>

            {myPayslips.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-400">
                No payslips have been issued for your account yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Period / Payslip No</th>
                      <th className="px-4 py-3 text-right">Gross</th>
                      <th className="px-4 py-3 text-right">Deductions</th>
                      <th className="px-4 py-3 text-right">Net Pay</th>
                      <th className="px-4 py-3">Payment Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {myPayslips.map((ps) => (
                      <tr key={ps.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{ps.period_label}</div>
                          <div className="font-mono text-[10px] text-slate-500">{ps.payslip_number}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium">{formatNgn(ps.gross_pay, ps.currency)}</td>
                        <td className="px-4 py-3 text-right text-amber-800">{formatNgn(ps.deductions_total, ps.currency)}</td>
                        <td className="px-4 py-3 text-right font-extrabold text-emerald-800">{formatNgn(ps.net_pay, ps.currency)}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${BADGE_CLASS[ps.payment_status] || ""}`}>
                            {ps.payment_status}
                          </span>
                          {ps.payment_reference && <div className="text-[10px] text-slate-400 mt-0.5">Ref: {ps.payment_reference}</div>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedPayslip(ps)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadPayslipPdf(ps)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0A2558] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#061738]"
                            >
                              <Download className="h-3 w-3" />
                              PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Own Compensation History */}
          {myCompHistory.length > 1 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 mb-3">
                <History className="h-4 w-4 text-slate-500" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">My Compensation History</h3>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {myCompHistory.map((h) => (
                  <div key={h.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-semibold text-slate-800">{h.effective_from} → {h.is_current ? "Present" : h.effective_to || "Ended"}</span>
                      {h.change_reason && <span className="ml-2 text-slate-500">({h.change_reason})</span>}
                    </div>
                    <span className="font-bold text-[#0A2558]">{formatNgn(h.monthly_gross)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SELF-SERVICE TAB 2: MY BENEFITS & REIMBURSEMENTS                     */}
      {/* ==================================================================== */}
      {portalTab === "my-benefits" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-sm font-bold text-[#0A2558]">My Benefits, Allowances &amp; Reimbursement Claims</h2>
              <p className="text-xs text-slate-500">Track approved benefits, welfare payments, and submit expense reimbursement requests.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowClaimModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738]"
            >
              <Plus className="h-3.5 w-3.5" />
              Request Reimbursement
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Category &amp; Title</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Approval</th>
                    <th className="px-4 py-3">Payment Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myBenefits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No benefits or reimbursement requests recorded for your profile.
                      </td>
                    </tr>
                  ) : (
                    myBenefits.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3 text-slate-600">{b.effective_date}</td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">{b.category.replace(/_/g, " ")}</span>
                          <div className="mt-1 font-bold text-slate-900">{b.title}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold">{formatNgn(b.amount)}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${BADGE_CLASS[b.status] || ""}`}>{b.status}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${BADGE_CLASS[b.payment_status] || ""}`}>{b.payment_status.replace(/_/g, " ")}</span>
                          {b.payment_reference && <div className="text-[10px] text-slate-400 mt-0.5">Ref: {b.payment_reference}</div>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {b.status === "pending" && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleCancelPending("benefit", b.id)}
                              className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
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
      {/* SELF-SERVICE TAB 3: MY LOANS, ADVANCES & DEDUCTIONS                  */}
      {/* ==================================================================== */}
      {portalTab === "my-loans" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-sm font-bold text-[#0A2558]">My Loans, Salary Advances &amp; Deductions</h2>
              <p className="text-xs text-slate-500">Apply for a staff loan or salary advance and track repayment schedules, balances, and active deductions.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowLoanModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#061738]"
            >
              <Plus className="h-3.5 w-3.5" />
              Apply for Loan / Advance
            </button>
          </div>

          {/* My Loans */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-100 px-5 py-3 text-xs font-bold uppercase text-slate-500">
              My Loan &amp; Salary Advance Applications ({myLoans.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ref / Type</th>
                    <th className="px-4 py-3 text-right">Requested</th>
                    <th className="px-4 py-3 text-right">Approved</th>
                    <th className="px-4 py-3 text-right">Monthly Installment</th>
                    <th className="px-4 py-3 text-right">Outstanding Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myLoans.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">No loan or salary advance applications found.</td>
                    </tr>
                  ) : (
                    myLoans.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono text-[11px] font-bold text-[#0A2558]">{l.loan_number}</div>
                          <div className="text-[11px] text-slate-600 capitalize">{l.loan_type.replace(/_/g, " ")} ({l.tenure_months} mo)</div>
                        </td>
                        <td className="px-4 py-3 text-right">{formatNgn(l.requested_amount)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{l.approved_amount != null ? formatNgn(l.approved_amount) : "—"}</td>
                        <td className="px-4 py-3 text-right">{l.monthly_installment != null ? formatNgn(l.monthly_installment) : "—"}</td>
                        <td className="px-4 py-3 text-right font-extrabold text-amber-900">{formatNgn(l.outstanding_balance)}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${BADGE_CLASS[l.status] || ""}`}>{l.status}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {l.status === "pending" && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleCancelPending("loan", l.id)}
                              className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* My Repayment History & Deductions */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
              <h3 className="text-xs font-bold uppercase text-slate-500">My Loan Repayment History ({myRepayments.length})</h3>
              {myRepayments.length === 0 ? (
                <p className="text-xs text-slate-400">No loan repayments recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {myRepayments.map((r) => (
                    <div key={r.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-semibold text-slate-800">{r.repayment_date}</span>
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-600">{r.source.replace(/_/g, " ")}</span>
                      </div>
                      <span className="font-bold text-emerald-700">{formatNgn(r.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
              <h3 className="text-xs font-bold uppercase text-slate-500">My Active &amp; Historical Deductions ({myDeductions.length})</h3>
              {myDeductions.length === 0 ? (
                <p className="text-xs text-slate-400">No individual deductions scheduled on your profile.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {myDeductions.map((d) => (
                    <div key={d.id} className="flex items-center justify-between py-2">
                      <div>
                        <div className="font-bold text-slate-800">{d.name}</div>
                        <div className="text-[10px] text-slate-500">{d.deduction_type.replace(/_/g, " ")} • {d.effective_from}</div>
                      </div>
                      <span className="font-bold text-amber-900">
                        {d.calculation_mode === "fixed_amount" ? formatNgn(d.amount) : `${d.percentage_rate}%`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Payslip Detail Inspection Modal */}
      {selectedPayslip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0A2558]">Payslip {selectedPayslip.payslip_number}</h3>
                <p className="text-[11px] text-slate-500">Period: {selectedPayslip.period_label} • Status: {selectedPayslip.payment_status.toUpperCase()}</p>
              </div>
              <button type="button" onClick={() => setSelectedPayslip(null)} className="font-bold text-slate-400 hover:text-slate-700">✕</button>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase text-slate-400">Earnings &amp; Allowances</p>
              <div className="flex justify-between py-1"><span>Basic Salary</span><span className="font-semibold">{formatNgn(selectedPayslip.basic_salary)}</span></div>
              {(selectedPayslip.allowances_breakdown || []).map((a, idx) => (
                <div key={idx} className="flex justify-between py-1"><span>{a.name}</span><span>{formatNgn(a.amount)}</span></div>
              ))}
              {Number(selectedPayslip.bonuses_total || 0) > 0 && (
                <div className="flex justify-between py-1"><span>Bonuses / Commissions / Benefits</span><span>{formatNgn(selectedPayslip.bonuses_total)}</span></div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-[#0A2558]">
                <span>Gross Pay</span><span>{formatNgn(selectedPayslip.gross_pay)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase text-amber-700">Itemized Deductions</p>
              {(selectedPayslip.deductions_breakdown || []).length === 0 ? (
                <p className="text-slate-400 italic">No deductions applied.</p>
              ) : (
                (selectedPayslip.deductions_breakdown || []).map((d, idx) => (
                  <div key={idx} className="flex justify-between py-1">
                    <span>{d.name} <span className="text-[10px] text-slate-400">({d.type.replace(/_/g, " ")})</span></span>
                    <span className="text-amber-800">-{formatNgn(d.amount)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-amber-900">
                <span>Total Deductions</span><span>-{formatNgn(selectedPayslip.deductions_total)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-sm font-extrabold text-emerald-900">
              <span>NET PAY</span>
              <span>{formatNgn(selectedPayslip.net_pay, selectedPayslip.currency)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedPayslip(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Close</button>
              <button type="button" onClick={() => downloadPayslipPdf(selectedPayslip)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reimbursement Request Modal */}
      {showClaimModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Submit Reimbursement Request</h3>
            <form onSubmit={handleSubmitClaim} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Expense / Claim Title *</label>
                <input required value={claimForm.title} onChange={(e) => setClaimForm({ ...claimForm, title: e.target.value })} placeholder="Client travel transport / Official stationery" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Amount (₦) *</label>
                  <input type="number" min="1" step="0.01" required value={claimForm.amount} onChange={(e) => setClaimForm({ ...claimForm, amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Expense Date *</label>
                  <input type="date" required value={claimForm.effective_date} onChange={(e) => setClaimForm({ ...claimForm, effective_date: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Receipt Reference</label>
                <input value={claimForm.receipt_reference} onChange={(e) => setClaimForm({ ...claimForm, receipt_reference: e.target.value })} placeholder="REC-12345" className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Details</label>
                <textarea rows={2} value={claimForm.description} onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 p-2.5" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowClaimModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Submit Claim</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Loan / Salary Advance Application Modal */}
      {showLoanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Apply for Staff Loan or Salary Advance</h3>
            <p className="text-[11px] text-slate-500 mt-1">All applications require independent management approval and Finance disbursement.</p>
            <form onSubmit={handleApplyLoan} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Application Type</label>
                <select value={loanForm.loan_type} onChange={(e) => setLoanForm({ ...loanForm, loan_type: e.target.value as any })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3">
                  <option value="salary_advance">Salary Advance</option>
                  <option value="staff_loan">Staff Loan</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700">Requested Amount (₦) *</label>
                  <input type="number" min="1" step="0.01" required value={loanForm.requested_amount} onChange={(e) => setLoanForm({ ...loanForm, requested_amount: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700">Repayment Tenure (Months) *</label>
                  <input type="number" min="1" max="60" required value={loanForm.tenure_months} onChange={(e) => setLoanForm({ ...loanForm, tenure_months: e.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Purpose / Reason *</label>
                <textarea rows={3} required value={loanForm.reason} onChange={(e) => setLoanForm({ ...loanForm, reason: e.target.value })} placeholder="State the purpose of your loan or salary advance request…" className="mt-1 w-full rounded-xl border border-slate-200 p-2.5" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowLoanModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="rounded-xl bg-[#0A2558] px-4 py-2 font-bold text-white">Submit Application</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
