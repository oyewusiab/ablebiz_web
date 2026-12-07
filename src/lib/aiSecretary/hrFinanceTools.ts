import { getHrPermissions } from "../hrPermissions";
import {
  buildHrFinancialSummary,
  formatNgn,
  roundMoney,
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
} from "../hrFinanceEngine";
import {
  formatFriendlySourceNames,
  resolveAuthorizedLinks,
} from "./capabilityCatalogue";
import { ABILITY_TIMEZONE, formatDateTimeLagos } from "./dateUtils";
import type {
  AssistantCallerContext,
  AssistantResponsePayload,
  ClassifiedIntent,
  QueryResultStatus,
  SuiteLinkItem,
  SuiteModuleId,
} from "./types";

export interface HrFinanceToolAdapter {
  queryTable<T = Record<string, any>>(
    tableName: string,
    options?: {
      select?: string;
      filters?: Array<{ column: string; op: string; value: unknown }>;
      orderBy?: { column: string; ascending?: boolean };
      limit?: number;
    }
  ): Promise<{ data: T[] | null; error: { code?: string; message: string } | null }>;
}

function buildSourceMeta(
  caller: AssistantCallerContext,
  tablesQueried: string[],
  reportingPeriodLabel: string,
  now: Date,
  scopeDescription: string,
  technicalDetails?: string
) {
  return {
    tablesQueried,
    sourcesLabel: formatFriendlySourceNames(tablesQueried),
    reportingPeriodLabel,
    timezone: ABILITY_TIMEZONE,
    fetchedAtIso: now.toISOString(),
    fetchedAtFormatted: formatDateTimeLagos(now),
    roleApplied: caller.role,
    scopeDescription,
    technicalDetails,
  };
}

function buildDeniedPayload(
  caller: AssistantCallerContext,
  intent: ClassifiedIntent,
  moduleId: SuiteModuleId,
  title: string,
  reason: string,
  now: Date,
  prefix: string
): AssistantResponsePayload {
  const links = resolveAuthorizedLinks(caller, [
    {
      label: "My Staff Portal (Own Pay & Finance)",
      path: "/admin/hr/portal",
      route: "/admin/hr/portal",
      moduleId: "employee_self_service",
      description: "View your own compensation, payslips, benefits, loans, and deductions.",
    },
    {
      label: "Manager Workbench",
      path: "/admin/dashboard",
      route: "/admin/dashboard",
      moduleId: "dashboard",
    },
  ]);

  return {
    status: "permission_denied",
    intentType: intent.intentType,
    moduleId,
    title,
    summary: reason,
    markdown: [
      `${prefix}### ${title}`,
      reason,
      `- **Your Verified Authorization Role:** **${caller.roleLabel}** (\`${caller.role}\`)`,
      `- **Personal Records Available:** You can always view your own compensation, payslips, reimbursement claims, and loans in [My Staff Portal](/admin/hr/portal), or ask me *"Show my payslips"* or *"What is my loan balance?"*.`,
    ].join("\n\n"),
    metrics: [
      { label: "Verified Role", value: caller.roleLabel, tone: "slate" },
      { label: "Org-Wide HR Finance", value: "Restricted", tone: "amber" },
    ],
    links,
    followUpSuggestions: [
      "Show my own compensation and payslips",
      "What is my personal loan balance?",
      "What happened to my reimbursement request?",
    ],
    sourceMeta: buildSourceMeta(
      caller,
      [],
      intent.dateRange.label,
      now,
      "Permission boundary enforced (zero unauthorized HR financial rows queried)"
    ),
  };
}

function buildToolErrorPayload(
  caller: AssistantCallerContext,
  intent: ClassifiedIntent,
  moduleId: SuiteModuleId,
  toolName: string,
  tableName: string,
  error: { code?: string; message: string },
  now: Date,
  prefix: string
): AssistantResponsePayload {
  return {
    status: "query_error",
    intentType: intent.intentType,
    moduleId,
    title: "Live HR Financial Data Temporarily Unavailable",
    summary: `Could not retrieve verified records via ${toolName}.`,
    markdown: [
      `${prefix}### Unable to Retrieve Live HR Financial Data`,
      `I could not retrieve live records from **${formatFriendlySourceNames([tableName])}** at this time, so I have **not** estimated or invented any figures.`,
      `- **Tool:** \`${toolName}\``,
      `- **Verified Reason:** ${error.message || "Database query failed."}`,
      `- **Next Step:** Please retry in a moment or inspect the module directly in [HR Financial Management](/admin/hr/finance-overview).`,
    ].join("\n\n"),
    metrics: [
      { label: "Data Status", value: "Retrieval Failed", tone: "red" },
      { label: "Estimated Figures", value: "None (Strict)", tone: "slate" },
    ],
    links: resolveAuthorizedLinks(caller, ["hr_finance", "hr_workspace", "dashboard"]),
    followUpSuggestions: ["Retry my last question", "What modules can my role access?"],
    errorDetails: error.message,
    sourceMeta: buildSourceMeta(
      caller,
      [tableName],
      intent.dateRange.label,
      now,
      `Tool failure in ${toolName}`,
      `code=${error.code || "unknown"} message=${error.message}`
    ),
  };
}

function isSelfScopedQuery(query: string): boolean {
  const q = query.toLowerCase();
  const asksForOthers =
    /\b(all staff|everyone|company|organization|organisation|team|employees|which staff|who has|our payroll|this month'?s payroll|we owing|total payroll|staff members)\b/.test(
      q
    );
  if (asksForOthers) return false;
  return /\b(my|mine|my own|i have|am i)\b/.test(q);
}

function resolveStaffName(staffMap: Map<string, any>, staffId: string): string {
  const row = staffMap.get(staffId);
  return row?.full_name || "Staff Member";
}

function resolveCallerStaffId(caller: AssistantCallerContext, staffRows: any[]): string | null {
  if (caller.profile?.id) return caller.profile.id;
  if (caller.userId) {
    const match = staffRows.find(
      (s) => s.id === caller.userId || s.auth_uid === caller.userId || s.user_id === caller.userId
    );
    if (match?.id) return match.id;
    return caller.userId;
  }
  return null;
}

function formatStatutoryRulesNote(rules: HrPayrollRule[]): string {
  if (!rules || rules.length === 0) {
    return "No statutory payroll templates were found in `hr_payroll_rules`.";
  }
  const active = rules.filter((r) => r.is_active);
  if (active.length === 0) {
    return `All **${rules.length}** Nigerian statutory payroll templates (${rules
      .map((r) => `\`${r.rule_code}\``)
      .join(", ")}) are currently **disabled** (\`is_active = false\`), producing **₦0.00** statutory deductions until Management & Finance validate the official rates.`;
  }
  return `**${active.length} of ${rules.length}** statutory rule(s) active: ${active
    .map((r) => `\`${r.rule_code}\``)
    .join(", ")}.`;
}

// ============================================================================
// TOOL 1: get_payroll_summary
// ============================================================================

export async function get_payroll_summary(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  const selfOnly = !perms.view_hr_finance;

  if (!caller.identityVerified) {
    return buildDeniedPayload(
      caller,
      intent,
      "payroll",
      "Identity Verification Required",
      "Your staff identity could not be verified for this session. Please refresh your profile before querying payroll records.",
      now,
      prefix
    );
  }

  // Ordinary staff / operations_manager asking about org-wide payroll -> STRICTLY DENIED
  if (selfOnly && !isSelfScopedQuery(intent.normalizedQuery)) {
    return buildDeniedPayload(
      caller,
      intent,
      "payroll",
      "Organization Payroll Summary Restricted",
      "Organization-wide payroll totals, salary disbursements, and unpaid payroll liabilities are restricted to Super Admin, System Administrator, and Accounts Officer roles to protect employee remuneration confidentiality.",
      now,
      prefix
    );
  }

  // Self-service payslip summary for ordinary staff / operations_manager
  if (selfOnly) {
    const [payslipsRes, staffRes] = await Promise.all([
      adapter.queryTable<HrPayslip>("hr_payslips", {
        orderBy: { column: "period_year", ascending: false },
        limit: 100,
      }),
      adapter.queryTable("staff_profiles", { limit: 200 }),
    ]);
    if (payslipsRes.error) {
      return buildToolErrorPayload(caller, intent, "employee_self_service", "get_payroll_summary", "hr_payslips", payslipsRes.error, now, prefix);
    }
    const callerStaffId = resolveCallerStaffId(caller, staffRes.data || []);
    const ownPayslips = (payslipsRes.data || []).filter((p) => p.staff_id === callerStaffId);
    const latest = ownPayslips[0] || null;
    const status: QueryResultStatus = ownPayslips.length === 0 ? "empty" : "ok";

    const markdown = [
      `${prefix}### Your Personal Payslip Summary`,
      ownPayslips.length === 0
        ? "No issued payslips were found on your staff profile yet. Payslips are generated once a monthly payroll run is approved."
        : `Found **${ownPayslips.length}** issued payslip(s) for **${caller.userName}** (strictly scoped to your own account).`,
      latest
        ? [
            `#### Latest Payslip (${latest.period_label} — ${latest.payslip_number})`,
            `- **Basic Salary:** ${formatNgn(latest.basic_salary)}`,
            `- **Allowances:** ${formatNgn(latest.allowances_total)}`,
            `- **Gross Pay:** ${formatNgn(latest.gross_pay)}`,
            `- **Total Deductions:** ${formatNgn(latest.deductions_total)}`,
            `- **Net Pay:** **${formatNgn(latest.net_pay)}**`,
            `- **Payment Status:** **${latest.payment_status.toUpperCase()}**${latest.payment_reference ? ` (Ref: \`${latest.payment_reference}\`)` : ""}`,
          ].join("\n")
        : "",
      `Download print-ready A4 PDF payslips anytime in [My Staff Portal → My Pay & Payslips](/admin/hr/portal).`,
    ]
      .filter(Boolean)
      .join("\n\n");

    return {
      status,
      intentType: "operational_report",
      moduleId: "employee_self_service",
      title: "My Payslips & Pay Summary",
      summary: latest
        ? `Latest payslip ${latest.period_label}: Net ${formatNgn(latest.net_pay)} (${latest.payment_status}).`
        : "No issued payslips found yet.",
      markdown,
      metrics: [
        { label: "Issued Payslips", value: ownPayslips.length, tone: "blue" },
        { label: "Latest Net Pay", value: latest ? formatNgn(latest.net_pay) : "—", tone: "emerald" },
        { label: "Payment Status", value: latest ? latest.payment_status.toUpperCase() : "None", tone: latest?.payment_status === "paid" ? "emerald" : "amber" },
      ],
      table:
        ownPayslips.length > 0
          ? {
              caption: "Your Issued Payslips",
              headers: ["Period", "Payslip No", "Gross", "Deductions", "Net Pay", "Payment Status"],
              rows: ownPayslips.slice(0, 12).map((p) => [
                p.period_label,
                p.payslip_number,
                formatNgn(p.gross_pay),
                formatNgn(p.deductions_total),
                formatNgn(p.net_pay),
                p.payment_status.toUpperCase(),
              ]),
            }
          : undefined,
      links: resolveAuthorizedLinks(caller, ["employee_self_service"]),
      followUpSuggestions: ["Show my current compensation", "What is my loan balance?"],
      sourceMeta: buildSourceMeta(
        caller,
        ["hr_payslips"],
        intent.dateRange.label,
        now,
        "Personal self-service payslips strictly scoped to authenticated staff_id"
      ),
    };
  }

  // Authorized HR Finance roles: super_admin, admin, accounts_officer
  const [runsRes, rulesRes, compRes] = await Promise.all([
    adapter.queryTable<HrPayrollRun>("hr_payroll_runs", {
      orderBy: { column: "period_year", ascending: false },
      limit: 100,
    }),
    adapter.queryTable<HrPayrollRule>("hr_payroll_rules", { limit: 50 }),
    adapter.queryTable<HrEmployeeCompensation>("hr_employee_compensation", { limit: 300 }),
  ]);

  if (runsRes.error) {
    return buildToolErrorPayload(caller, intent, "payroll", "get_payroll_summary", "hr_payroll_runs", runsRes.error, now, prefix);
  }

  const runs = runsRes.data || [];
  const rules = rulesRes.data || [];
  const compensations = compRes.data || [];
  const summary = buildHrFinancialSummary({
    payrollRuns: runs,
    compensations,
    loans: [],
    benefits: [],
    deductions: [],
  });

  const activeRuns = [...runs]
    .filter((r) => r.status !== "cancelled")
    .sort((a, b) => {
      const periodDiff =
        Number(b.period_year || 0) * 100 +
        Number(b.period_month || 0) -
        (Number(a.period_year || 0) * 100 + Number(a.period_month || 0));
      if (periodDiff !== 0) return periodDiff;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
  const latestRun = activeRuns[0] || null;
  const draftRuns = runs.filter((r) => r.status === "draft");
  const inReviewRuns = runs.filter((r) => r.status === "in_review");
  const approvedUnpaidRuns = runs.filter((r) => r.status === "approved" && r.payment_status === "unpaid");
  const paidRuns = runs.filter((r) => r.status === "paid");

  const status: QueryResultStatus = runs.length === 0 ? "empty" : "ok";

  const markdown = [
    `${prefix}### Monthly Payroll Summary (${intent.dateRange.label})`,
    runs.length === 0
      ? `No monthly payroll runs have been created yet in \`hr_payroll_runs\`. Current active monthly compensation commitment across **${summary.staffWithCompensationCount}** configured staff member(s) is **${formatNgn(summary.activeMonthlyPayrollCommitment)}** gross (actual persisted compensation baseline, not yet run as payroll).`
      : `Retrieved **${runs.length}** persisted payroll run(s) (${paidRuns.length} paid, ${approvedUnpaidRuns.length} approved & unpaid, ${inReviewRuns.length} in review, ${draftRuns.length} draft).`,
    latestRun
      ? [
          `#### Latest Active Payroll Period: **${latestRun.period_label}** (${latestRun.title})`,
          `- **Workflow Status:** **${latestRun.status.replace(/_/g, " ").toUpperCase()}** | **Payment Status:** **${latestRun.payment_status.toUpperCase()}**`,
          `- **Included Staff:** ${latestRun.employee_count}`,
          `- **Gross Payroll:** ${formatNgn(latestRun.total_gross)} | **Total Deductions:** ${formatNgn(latestRun.total_deductions)} | **Net Payroll:** **${formatNgn(latestRun.total_net_pay)}**`,
          `- **Finance Ledger Link:** ${
            latestRun.finance_expense_id
              ? `Posted to Finance Expenses (\`${latestRun.finance_expense_id.slice(0, 8)}…\`)`
              : latestRun.projected_expense_id
              ? "Confirmed liability in Finance Cash Flow Forecast (not yet paid)"
              : "Not yet posted to Finance"
          }`,
        ].join("\n")
      : "",
    `#### Actual Persisted Totals vs Unpaid Liabilities`,
    `- **Actual Confirmed Paid Net Payroll (${paidRuns.length} runs):** ${formatNgn(summary.totalPaidNet)} (Gross: ${formatNgn(summary.totalPaidGross)})`,
    `- **Approved But Unpaid Payroll Liability (${approvedUnpaidRuns.length} runs):** **${formatNgn(summary.approvedUnpaidPayrollTotal)}** *(Approved payroll is never marked paid automatically — requires Finance payment confirmation.)*`,
    `- **Active Monthly Compensation Commitment (Baseline):** ${formatNgn(summary.activeMonthlyPayrollCommitment)} across ${summary.staffWithCompensationCount} staff`,
    `#### Governance & Statutory Note`,
    `- ${formatStatutoryRulesNote(rules)}`,
    `Manage runs, approvals, payment confirmations, and PDF payslips in [HR Workspace → Compensation & Finance → Payroll](/admin/hr/payroll).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: "payroll",
    title: "Monthly Payroll Summary",
    summary: latestRun
      ? `Latest ${latestRun.period_label}: ${latestRun.status} (${latestRun.payment_status}), Net ${formatNgn(latestRun.total_net_pay)}. Unpaid approved liability: ${formatNgn(summary.approvedUnpaidPayrollTotal)}.`
      : `No payroll runs created yet. Active compensation baseline: ${formatNgn(summary.activeMonthlyPayrollCommitment)}/mo.`,
    markdown,
    metrics: [
      { label: "Latest Net Pay", value: latestRun ? formatNgn(latestRun.total_net_pay) : "₦0.00", tone: "blue" },
      { label: "Approved Unpaid", value: formatNgn(summary.approvedUnpaidPayrollTotal), tone: summary.approvedUnpaidPayrollTotal > 0 ? "amber" : "emerald" },
      { label: "In Review", value: inReviewRuns.length, tone: inReviewRuns.length > 0 ? "amber" : "slate" },
      { label: "Confirmed Paid Runs", value: paidRuns.length, tone: "emerald" },
    ],
    table:
      runs.length > 0
        ? {
            caption: "Persisted Monthly Payroll Runs",
            headers: ["Period", "Status", "Payment", "Staff", "Gross", "Deductions", "Net Pay"],
            rows: runs.slice(0, 12).map((r) => [
              r.period_label,
              r.status.replace(/_/g, " ").toUpperCase(),
              r.payment_status.toUpperCase(),
              String(r.employee_count),
              formatNgn(r.total_gross),
              formatNgn(r.total_deductions),
              formatNgn(r.total_net_pay),
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(caller, [
      { label: "Payroll Workspace", path: "/admin/hr/payroll", route: "/admin/hr/payroll", moduleId: "payroll" },
      { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
      { label: "HR Finance Reports", path: "/admin/hr/finance-reports", route: "/admin/hr/finance-reports", moduleId: "hr_finance" },
    ]),
    followUpSuggestions: [
      "How much are we owing in unpaid payroll?",
      "What is awaiting my approval?",
      "Show me the outstanding deductions",
    ],
    sourceMeta: buildSourceMeta(
      caller,
      ["hr_payroll_runs", "hr_payroll_rules", "hr_employee_compensation"],
      intent.dateRange.label,
      now,
      "Organization-wide HR Finance payroll records (actual persisted figures)"
    ),
  };
}

// ============================================================================
// TOOL 2: get_pending_payroll_approvals
// ============================================================================

export async function get_pending_payroll_approvals(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  if (!caller.identityVerified || !perms.view_hr_finance) {
    return buildDeniedPayload(
      caller,
      intent,
      "payroll",
      "Payroll Approval Queue Restricted",
      "Payroll review, approval, and unpaid liability queues are restricted to Super Admin, System Administrator, and Accounts Officer roles.",
      now,
      prefix
    );
  }

  const runsRes = await adapter.queryTable<HrPayrollRun>("hr_payroll_runs", {
    orderBy: { column: "period_year", ascending: false },
    limit: 100,
  });

  if (runsRes.error) {
    return buildToolErrorPayload(caller, intent, "payroll", "get_pending_payroll_approvals", "hr_payroll_runs", runsRes.error, now, prefix);
  }

  const runs = runsRes.data || [];
  const awaitingApproval = runs.filter((r) => r.status === "in_review");
  const awaitingPayment = runs.filter((r) => r.status === "approved" && r.payment_status === "unpaid");
  const drafts = runs.filter((r) => r.status === "draft");

  const awaitingApprovalTotal = roundMoney(
    awaitingApproval.reduce((s, r) => s + Number(r.total_net_pay || 0), 0)
  );
  const awaitingPaymentTotal = roundMoney(
    awaitingPayment.reduce((s, r) => s + Number(r.total_net_pay || 0), 0)
  );

  const actionQueue = [...awaitingApproval, ...awaitingPayment];
  const status: QueryResultStatus = actionQueue.length === 0 ? "empty" : "ok";

  const queueHighlights = actionQueue.slice(0, 6).map(
    (r) =>
      `- **${r.title}** (${r.period_label}): **${formatNgn(r.total_net_pay)}** net (${r.employee_count} staff) — **${r.status.replace(/_/g, " ").toUpperCase()} / ${r.payment_status.toUpperCase()}**`
  );

  const markdown = [
    `${prefix}### Payroll Approvals & Unpaid Payroll Liabilities`,
    `- **Awaiting Managing Director Approval (\`in_review\`):** **${awaitingApproval.length}** run(s) totaling **${formatNgn(awaitingApprovalTotal)}** net pay.`,
    `- **Approved & Unpaid (Awaiting Finance Payout Confirmation):** **${awaitingPayment.length}** run(s) totaling **${formatNgn(awaitingPaymentTotal)}** net pay.`,
    `- **Draft Runs In Preparation:** **${drafts.length}** run(s).`,
    queueHighlights.length > 0 ? `#### Runs Requiring Action\n${queueHighlights.join("\n")}` : "",
    awaitingApproval.length === 0 && awaitingPayment.length === 0
      ? "There are currently **zero** payroll runs awaiting approval or unpaid payout confirmation."
      : `**Reminder:** Approving a payroll run does **not** pay it automatically. Finance (\`accounts_officer\` or \`super_admin\`) must separately confirm payment with a bank reference in [Payroll](/admin/hr/payroll).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: "payroll",
    title: "Pending Payroll Approvals & Unpaid Liabilities",
    summary: `${awaitingApproval.length} awaiting approval (${formatNgn(awaitingApprovalTotal)}); ${awaitingPayment.length} approved & unpaid (${formatNgn(awaitingPaymentTotal)}).`,
    markdown,
    metrics: [
      { label: "Awaiting Approval", value: awaitingApproval.length, tone: awaitingApproval.length > 0 ? "amber" : "emerald" },
      { label: "In-Review Net", value: formatNgn(awaitingApprovalTotal), tone: "blue" },
      { label: "Unpaid Approved Runs", value: awaitingPayment.length, tone: awaitingPayment.length > 0 ? "amber" : "emerald" },
      { label: "Unpaid Payroll Liability", value: formatNgn(awaitingPaymentTotal), tone: awaitingPaymentTotal > 0 ? "red" : "emerald" },
    ],
    table:
      actionQueue.length > 0
        ? {
            caption: "Payroll Runs Requiring Approval or Payment Confirmation",
            headers: ["Period", "Title", "Status", "Payment", "Staff", "Net Pay"],
            rows: actionQueue.map((r) => [
              r.period_label,
              r.title,
              r.status.replace(/_/g, " ").toUpperCase(),
              r.payment_status.toUpperCase(),
              String(r.employee_count),
              formatNgn(r.total_net_pay),
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(caller, [
      { label: "Open Payroll Workspace", path: "/admin/hr/payroll", route: "/admin/hr/payroll", moduleId: "payroll" },
      { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
    ]),
    followUpSuggestions: [
      "Give me a summary of this month's payroll",
      "What is awaiting my approval?",
    ],
    sourceMeta: buildSourceMeta(
      caller,
      ["hr_payroll_runs"],
      intent.dateRange.label,
      now,
      "Persisted payroll runs in in_review and approved/unpaid states"
    ),
  };
}

// ============================================================================
// TOOL 3: get_employee_compensation
// ============================================================================

export async function get_employee_compensation(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  const selfOnly = !perms.view_hr_finance;

  if (!caller.identityVerified) {
    return buildDeniedPayload(caller, intent, "hr_finance", "Identity Verification Required", "Please refresh your staff profile before querying compensation records.", now, prefix);
  }

  if (selfOnly && !isSelfScopedQuery(intent.normalizedQuery)) {
    return buildDeniedPayload(
      caller,
      intent,
      "hr_finance",
      "Employee Compensation Records Restricted",
      "Organization-wide employee compensation and salary structure records are strictly restricted to Super Admin, System Administrator, and Accounts Officer roles. Operations Managers and ordinary staff cannot view other employees' salaries.",
      now,
      prefix
    );
  }

  const [compRes, structRes, staffRes] = await Promise.all([
    adapter.queryTable<HrEmployeeCompensation>("hr_employee_compensation", {
      orderBy: { column: "effective_from", ascending: false },
      limit: 300,
    }),
    selfOnly
      ? Promise.resolve({ data: [] as HrSalaryStructure[], error: null })
      : adapter.queryTable<HrSalaryStructure>("hr_salary_structures", { limit: 100 }),
    adapter.queryTable("staff_profiles", { limit: 200 }),
  ]);

  if (compRes.error) {
    return buildToolErrorPayload(caller, intent, "hr_finance", "get_employee_compensation", "hr_employee_compensation", compRes.error, now, prefix);
  }

  const staffRows = staffRes.data || [];
  const staffMap = new Map<string, any>();
  staffRows.forEach((s: any) => staffMap.set(s.id, s));

  const callerStaffId = resolveCallerStaffId(caller, staffRows);
  const allComps = compRes.data || [];
  const scopedComps = selfOnly
    ? allComps.filter((c) => c.staff_id === callerStaffId)
    : allComps;
  const activeComps = scopedComps.filter((c) => c.is_current);
  const historyCount = scopedComps.filter((c) => !c.is_current).length;
  const totalMonthlyGross = roundMoney(
    activeComps.reduce((s, c) => s + Number(c.monthly_gross || 0), 0)
  );
  const structures = structRes.data || [];

  const status: QueryResultStatus = activeComps.length === 0 ? "empty" : "ok";

  const markdown = [
    `${prefix}### ${selfOnly ? "Your Personal Compensation Package" : "Employee Compensation & Salary Structures"}`,
    activeComps.length === 0
      ? selfOnly
        ? "No active compensation record is currently assigned to your profile. Contact HR or Management if you expect a configured salary package."
        : "No active employee compensation records are configured yet in `hr_employee_compensation`."
      : selfOnly
      ? `Your active monthly gross remuneration is **${formatNgn(activeComps[0].monthly_gross)}** (Basic: ${formatNgn(activeComps[0].basic_salary)}, Housing: ${formatNgn(activeComps[0].housing_allowance)}, Transport: ${formatNgn(activeComps[0].transport_allowance)}, Other: ${formatNgn(activeComps[0].other_allowances_total)}), effective **${activeComps[0].effective_from}**.`
      : `**${activeComps.length}** active employee compensation record(s) configured across **${structures.length}** salary structure(s), representing an actual monthly gross commitment of **${formatNgn(totalMonthlyGross)}** (${historyCount} historical revision(s) preserved).`,
    selfOnly
      ? `View full details and payslips in [My Staff Portal → My Pay & Payslips](/admin/hr/portal).`
      : `Manage salary structures and effective-dated revisions in [HR Workspace → Compensation & Finance → Compensation](/admin/hr/compensation).`,
  ].join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: selfOnly ? "employee_self_service" : "hr_finance",
    title: selfOnly ? "My Compensation Summary" : "Employee Compensation Summary",
    summary: `${activeComps.length} active compensation record(s); Monthly Gross: ${formatNgn(totalMonthlyGross)}.`,
    markdown,
    metrics: [
      { label: selfOnly ? "Your Monthly Gross" : "Monthly Commitment", value: formatNgn(totalMonthlyGross), tone: "blue" },
      { label: "Active Records", value: activeComps.length, tone: "emerald" },
      ...(!selfOnly ? [{ label: "Salary Structures", value: structures.length, tone: "slate" as const }] : []),
      { label: "Historical Revisions", value: historyCount, tone: "slate" },
    ],
    table:
      activeComps.length > 0
        ? {
            caption: selfOnly ? "Your Active Compensation" : "Active Employee Remuneration",
            headers: ["Employee", "Basic", "Housing", "Transport", "Other", "Monthly Gross", "Effective From"],
            rows: activeComps.slice(0, 20).map((c) => [
              c.staff?.full_name || resolveStaffName(staffMap, c.staff_id),
              formatNgn(c.basic_salary),
              formatNgn(c.housing_allowance),
              formatNgn(c.transport_allowance),
              formatNgn(c.other_allowances_total),
              formatNgn(c.monthly_gross),
              c.effective_from,
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(
      caller,
      selfOnly
        ? ["employee_self_service"]
        : [
            { label: "Compensation & Salary Structures", path: "/admin/hr/compensation", route: "/admin/hr/compensation", moduleId: "hr_finance" },
            { label: "Payroll Workspace", path: "/admin/hr/payroll", route: "/admin/hr/payroll", moduleId: "payroll" },
          ]
    ),
    followUpSuggestions: selfOnly
      ? ["Show my payslips", "What is my loan balance?"]
      : ["Where can I update an employee's salary structure?", "Give me a summary of this month's payroll"],
    sourceMeta: buildSourceMeta(
      caller,
      selfOnly ? ["hr_employee_compensation"] : ["hr_employee_compensation", "hr_salary_structures"],
      intent.dateRange.label,
      now,
      selfOnly ? "Personal compensation scoped to authenticated staff_id" : "Organization-wide active & historical compensation"
    ),
  };
}

// ============================================================================
// TOOL 4: get_staff_loan_balances
// ============================================================================

export async function get_staff_loan_balances(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  const selfOnly = !perms.view_hr_finance;

  if (!caller.identityVerified) {
    return buildDeniedPayload(caller, intent, "hr_finance", "Identity Verification Required", "Please refresh your staff profile before querying staff loan records.", now, prefix);
  }

  if (selfOnly && !isSelfScopedQuery(intent.normalizedQuery)) {
    return buildDeniedPayload(
      caller,
      intent,
      "hr_finance",
      "Organization Staff Loans Restricted",
      "Company-wide staff loan and salary advance balances are confidential financial records restricted to Super Admin, System Administrator, and Accounts Officer roles.",
      now,
      prefix
    );
  }

  const [loansRes, repaymentsRes, staffRes] = await Promise.all([
    adapter.queryTable<HrStaffLoan>("hr_staff_loans", {
      orderBy: { column: "created_at", ascending: false },
      limit: 200,
    }),
    adapter.queryTable<HrLoanRepayment>("hr_loan_repayments", {
      orderBy: { column: "repayment_date", ascending: false },
      limit: 300,
    }),
    adapter.queryTable("staff_profiles", { limit: 200 }),
  ]);

  if (loansRes.error) {
    return buildToolErrorPayload(caller, intent, "hr_finance", "get_staff_loan_balances", "hr_staff_loans", loansRes.error, now, prefix);
  }

  const staffRows = staffRes.data || [];
  const staffMap = new Map<string, any>();
  staffRows.forEach((s: any) => staffMap.set(s.id, s));

  const callerStaffId = resolveCallerStaffId(caller, staffRows);
  const loans = selfOnly
    ? (loansRes.data || []).filter((l) => l.staff_id === callerStaffId)
    : loansRes.data || [];
  const repayments = selfOnly
    ? (repaymentsRes.data || []).filter((r) => r.staff_id === callerStaffId)
    : repaymentsRes.data || [];

  const activeLoans = loans.filter(
    (l) => ["disbursed", "repaying"].includes(l.status) && Number(l.outstanding_balance || 0) > 0
  );
  const pendingLoans = loans.filter((l) => l.status === "pending");
  const approvedUndisbursed = loans.filter((l) => l.status === "approved");
  const settledLoans = loans.filter((l) => l.status === "settled");

  const totalOutstanding = roundMoney(
    activeLoans.reduce((s, l) => s + Number(l.outstanding_balance || 0), 0)
  );
  const totalRepaid = roundMoney(
    loans.reduce((s, l) => s + Number(l.total_repaid || 0), 0)
  );

  const status: QueryResultStatus = loans.length === 0 ? "empty" : "ok";

  const activeLoanHighlights = activeLoans.slice(0, 5).map(
    (l) =>
      `- **${l.loan_number}** — ${l.staff?.full_name || resolveStaffName(staffMap, l.staff_id)} (${l.loan_type.replace(/_/g, " ")}): **${formatNgn(l.outstanding_balance)}** remaining (Repaid: ${formatNgn(l.total_repaid)}, Status: ${l.status.toUpperCase()})`
  );

  const markdown = [
    `${prefix}### ${selfOnly ? "Your Staff Loans & Salary Advances" : "Staff Loans & Outstanding Balances"}`,
    loans.length === 0
      ? selfOnly
        ? "You do not have any staff loan or salary advance records."
        : "No staff loan or salary advance applications are currently recorded in `hr_staff_loans`."
      : [
          `- **Active Outstanding Balance:** **${formatNgn(totalOutstanding)}** across **${activeLoans.length}** active loan(s)`,
          `- **Total Repaid to Date:** ${formatNgn(totalRepaid)} (${repayments.length} repayment entry/entries recorded)`,
          `- **Pending Review:** ${pendingLoans.length} • **Approved (Awaiting Disbursement):** ${approvedUndisbursed.length} • **Settled:** ${settledLoans.length}`,
        ].join("\n"),
    activeLoanHighlights.length > 0
      ? `#### Active Outstanding Loans\n${activeLoanHighlights.join("\n")}`
      : "",
    selfOnly
      ? `Manage or apply in [My Staff Portal → My Loans & Deductions](/admin/hr/portal).`
      : `Review applications, disbursements, and repayment schedules in [HR Workspace → Compensation & Finance → Loans & Advances](/admin/hr/loans).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: selfOnly ? "employee_self_service" : "hr_finance",
    title: selfOnly ? "My Loan Balances" : "Staff Loan & Advance Balances",
    summary: `Outstanding balance: ${formatNgn(totalOutstanding)} across ${activeLoans.length} active loan(s); ${pendingLoans.length} pending.`,
    markdown,
    metrics: [
      { label: "Outstanding Balance", value: formatNgn(totalOutstanding), tone: totalOutstanding > 0 ? "amber" : "emerald" },
      { label: "Active Loans", value: activeLoans.length, tone: "blue" },
      { label: "Pending Review", value: pendingLoans.length, tone: pendingLoans.length > 0 ? "amber" : "slate" },
      { label: "Total Repaid", value: formatNgn(totalRepaid), tone: "emerald" },
    ],
    table:
      loans.length > 0
        ? {
            caption: selfOnly ? "Your Loan & Advance Records" : "Staff Loans & Balances",
            headers: ["Loan No", "Employee", "Type", "Approved", "Repaid", "Outstanding", "Status"],
            rows: loans.slice(0, 15).map((l) => [
              l.loan_number,
              l.staff?.full_name || resolveStaffName(staffMap, l.staff_id),
              l.loan_type.replace(/_/g, " "),
              formatNgn(l.approved_amount ?? l.requested_amount),
              formatNgn(l.total_repaid),
              formatNgn(l.outstanding_balance),
              l.status.toUpperCase(),
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(
      caller,
      selfOnly
        ? ["employee_self_service"]
        : [
            { label: "Loans & Advances", path: "/admin/hr/loans", route: "/admin/hr/loans", moduleId: "hr_finance" },
            { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
          ]
    ),
    followUpSuggestions: selfOnly
      ? ["Show my payslips", "What happened to my reimbursement request?"]
      : ["What is awaiting my approval?", "Show me the outstanding deductions"],
    sourceMeta: buildSourceMeta(
      caller,
      ["hr_staff_loans", "hr_loan_repayments"],
      intent.dateRange.label,
      now,
      selfOnly ? "Personal loans strictly scoped to authenticated staff_id" : "Organization-wide staff loan & repayment ledger"
    ),
  };
}

// ============================================================================
// TOOL 5: get_pending_benefit_requests
// ============================================================================

export async function get_pending_benefit_requests(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  const selfOnly = !perms.view_hr_finance;

  if (!caller.identityVerified) {
    return buildDeniedPayload(caller, intent, "hr_finance", "Identity Verification Required", "Please refresh your staff profile before querying benefit and reimbursement records.", now, prefix);
  }

  if (selfOnly && !isSelfScopedQuery(intent.normalizedQuery) && /\b(all|staff|everyone|team|company|organization)\b/i.test(intent.normalizedQuery)) {
    return buildDeniedPayload(
      caller,
      intent,
      "hr_finance",
      "Organization Benefits & Reimbursements Restricted",
      "Company-wide staff benefits and reimbursement claims are restricted to Super Admin, System Administrator, and Accounts Officer roles.",
      now,
      prefix
    );
  }

  const [benRes, staffRes] = await Promise.all([
    adapter.queryTable<HrStaffBenefit>("hr_staff_benefits", {
      orderBy: { column: "created_at", ascending: false },
      limit: 200,
    }),
    adapter.queryTable("staff_profiles", { limit: 200 }),
  ]);

  if (benRes.error) {
    return buildToolErrorPayload(caller, intent, "hr_finance", "get_pending_benefit_requests", "hr_staff_benefits", benRes.error, now, prefix);
  }

  const staffRows = staffRes.data || [];
  const staffMap = new Map<string, any>();
  staffRows.forEach((s: any) => staffMap.set(s.id, s));

  const callerStaffId = resolveCallerStaffId(caller, staffRows);
  const benefits = selfOnly
    ? (benRes.data || []).filter((b) => b.staff_id === callerStaffId)
    : benRes.data || [];

  const q = intent.normalizedQuery.toLowerCase();
  const reimbursementOnly = /\breimbursement\b/.test(q) && !/\b(benefit|welfare|bonus|medical)\b/.test(q);
  const relevant = reimbursementOnly
    ? benefits.filter((b) => b.category === "reimbursement")
    : benefits;

  const pending = relevant.filter((b) => b.status === "pending");
  const approvedUnpaid = relevant.filter((b) => b.status === "approved" && b.payment_status === "unpaid");
  const paid = relevant.filter((b) => b.payment_status === "paid");

  const pendingTotal = roundMoney(pending.reduce((s, b) => s + Number(b.amount || 0), 0));
  const approvedUnpaidTotal = roundMoney(approvedUnpaid.reduce((s, b) => s + Number(b.amount || 0), 0));
  const paidTotal = roundMoney(paid.reduce((s, b) => s + Number(b.amount || 0), 0));

  const status: QueryResultStatus = relevant.length === 0 ? "empty" : "ok";
  const label = reimbursementOnly ? "Reimbursement Claims" : "Benefits, Welfare & Reimbursements";

  const recentHighlights = relevant.slice(0, 5).map(
    (b) =>
      `- **${b.title}** — ${b.staff?.full_name || resolveStaffName(staffMap, b.staff_id)} (${formatNgn(b.amount)}): Approval **${b.status.toUpperCase()}**, Payment **${b.payment_status.replace(/_/g, " ").toUpperCase()}**`
  );

  const markdown = [
    `${prefix}### ${selfOnly ? `Your ${label}` : label}`,
    relevant.length === 0
      ? `No ${label.toLowerCase()} records were found${selfOnly ? " on your profile" : ""}.`
      : [
          `- **Pending Approval:** **${pending.length}** item(s) totaling **${formatNgn(pendingTotal)}**`,
          `- **Approved & Awaiting Finance Payment:** **${approvedUnpaid.length}** item(s) totaling **${formatNgn(approvedUnpaidTotal)}**`,
          `- **Confirmed Paid:** **${paid.length}** item(s) totaling **${formatNgn(paidTotal)}**`,
        ].join("\n"),
    recentHighlights.length > 0
      ? `#### Recent ${label}\n${recentHighlights.join("\n")}`
      : "",
    selfOnly
      ? `Submit or track your claims in [My Staff Portal → My Benefits & Claims](/admin/hr/portal).`
      : `Review decisions and Finance payout confirmations in [HR Workspace → Compensation & Finance → Benefits & Welfare](/admin/hr/benefits).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: selfOnly ? "employee_self_service" : "hr_finance",
    title: selfOnly ? `My ${label}` : label,
    summary: `${pending.length} pending (${formatNgn(pendingTotal)}), ${approvedUnpaid.length} approved unpaid (${formatNgn(approvedUnpaidTotal)}), ${paid.length} paid (${formatNgn(paidTotal)}).`,
    markdown,
    metrics: [
      { label: "Pending Review", value: pending.length, tone: pending.length > 0 ? "amber" : "emerald" },
      { label: "Approved Unpaid", value: formatNgn(approvedUnpaidTotal), tone: approvedUnpaidTotal > 0 ? "blue" : "slate" },
      { label: "Confirmed Paid", value: formatNgn(paidTotal), tone: "emerald" },
    ],
    table:
      relevant.length > 0
        ? {
            caption: selfOnly ? `Your ${label}` : `Persisted ${label}`,
            headers: ["Employee", "Category", "Title", "Amount", "Approval", "Payment"],
            rows: relevant.slice(0, 15).map((b) => [
              b.staff?.full_name || resolveStaffName(staffMap, b.staff_id),
              b.category.replace(/_/g, " "),
              b.title,
              formatNgn(b.amount),
              b.status.toUpperCase(),
              b.payment_status.replace(/_/g, " ").toUpperCase(),
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(
      caller,
      selfOnly
        ? ["employee_self_service"]
        : [
            { label: "Benefits & Welfare", path: "/admin/hr/benefits", route: "/admin/hr/benefits", moduleId: "hr_finance" },
            { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
          ]
    ),
    followUpSuggestions: selfOnly
      ? ["Show my payslips", "What is my loan balance?"]
      : ["What is awaiting my approval?", "Give me a summary of this month's payroll"],
    sourceMeta: buildSourceMeta(
      caller,
      ["hr_staff_benefits"],
      intent.dateRange.label,
      now,
      selfOnly ? "Personal benefit & reimbursement claims scoped to authenticated staff_id" : "Organization-wide benefits & reimbursement records"
    ),
  };
}

// ============================================================================
// TOOL 6: get_employee_deductions
// ============================================================================

export async function get_employee_deductions(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  const selfOnly = !perms.view_hr_finance;

  if (!caller.identityVerified) {
    return buildDeniedPayload(caller, intent, "hr_finance", "Identity Verification Required", "Please refresh your staff profile before querying deduction records.", now, prefix);
  }

  if (selfOnly && !isSelfScopedQuery(intent.normalizedQuery)) {
    return buildDeniedPayload(
      caller,
      intent,
      "hr_finance",
      "Organization Deductions Restricted",
      "Organization-wide employee deductions and statutory payroll templates are restricted to Super Admin, System Administrator, and Accounts Officer roles.",
      now,
      prefix
    );
  }

  const [dedRes, rulesRes, staffRes] = await Promise.all([
    adapter.queryTable<HrStaffDeduction>("hr_staff_deductions", {
      orderBy: { column: "effective_from", ascending: false },
      limit: 200,
    }),
    selfOnly
      ? Promise.resolve({ data: [] as HrPayrollRule[], error: null })
      : adapter.queryTable<HrPayrollRule>("hr_payroll_rules", { limit: 50 }),
    adapter.queryTable("staff_profiles", { limit: 200 }),
  ]);

  if (dedRes.error) {
    return buildToolErrorPayload(caller, intent, "hr_finance", "get_employee_deductions", "hr_staff_deductions", dedRes.error, now, prefix);
  }

  const staffRows = staffRes.data || [];
  const staffMap = new Map<string, any>();
  staffRows.forEach((s: any) => staffMap.set(s.id, s));

  const callerStaffId = resolveCallerStaffId(caller, staffRows);
  const deductions = selfOnly
    ? (dedRes.data || []).filter((d) => d.staff_id === callerStaffId)
    : dedRes.data || [];
  const active = deductions.filter((d) => d.is_active);
  const recurring = active.filter((d) => d.schedule_type === "recurring_monthly");
  const oneTime = active.filter((d) => d.schedule_type === "one_time");
  const fixedMonthlyTotal = roundMoney(
    active
      .filter((d) => d.calculation_mode === "fixed_amount")
      .reduce((s, d) => s + Number(d.amount || 0), 0)
  );
  const rules = rulesRes.data || [];

  const status: QueryResultStatus = deductions.length === 0 && rules.length === 0 ? "empty" : "ok";

  const deductionHighlights = active.slice(0, 5).map((d) => {
    const impact =
      d.calculation_mode === "fixed_amount"
        ? formatNgn(d.amount)
        : `${d.percentage_rate}% of ${d.calculation_mode === "percentage_of_basic" ? "Basic" : "Gross"}`;
    return `- **${d.name}** — ${d.staff?.full_name || resolveStaffName(staffMap, d.staff_id)} (${d.schedule_type.replace(/_/g, " ")}): **${impact}**`;
  });

  const markdown = [
    `${prefix}### ${selfOnly ? "Your Scheduled Payroll Deductions" : "Employee Deductions & Statutory Rules"}`,
    active.length === 0
      ? `No active individual employee deduction schedules are currently configured${selfOnly ? " on your profile" : ""}.`
      : [
          `- **Active Deductions:** **${active.length}** (${recurring.length} recurring monthly, ${oneTime.length} one-time)`,
          `- **Fixed-Amount Deduction Total:** **${formatNgn(fixedMonthlyTotal)}** *(percentage-based deductions compute dynamically during payroll generation)*`,
        ].join("\n"),
    deductionHighlights.length > 0
      ? `#### Active Employee Deductions\n${deductionHighlights.join("\n")}`
      : "",
    !selfOnly ? `#### Configurable Nigerian Statutory Templates\n- ${formatStatutoryRulesNote(rules)}` : "",
    selfOnly
      ? `View your deductions in [My Staff Portal → My Loans & Deductions](/admin/hr/portal).`
      : `Manage deductions and inspect statutory rules in [HR Workspace → Compensation & Finance → Deductions](/admin/hr/deductions).`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    status,
    intentType: "operational_report",
    moduleId: selfOnly ? "employee_self_service" : "hr_finance",
    title: selfOnly ? "My Payroll Deductions" : "Employee Deductions & Statutory Rules",
    summary: `${active.length} active deduction(s) (${recurring.length} recurring, ${oneTime.length} one-time); fixed total ${formatNgn(fixedMonthlyTotal)}.`,
    markdown,
    metrics: [
      { label: "Active Deductions", value: active.length, tone: "blue" },
      { label: "Recurring Monthly", value: recurring.length, tone: "slate" },
      { label: "Fixed Amount Total", value: formatNgn(fixedMonthlyTotal), tone: "amber" },
      ...(!selfOnly
        ? [{ label: "Active Statutory Rules", value: `${rules.filter((r) => r.is_active).length}/${rules.length}`, tone: "slate" as const }]
        : []),
    ],
    table:
      active.length > 0
        ? {
            caption: selfOnly ? "Your Active Deductions" : "Active Employee Deduction Schedules",
            headers: ["Employee", "Deduction", "Type", "Schedule", "Impact", "Effective"],
            rows: active.slice(0, 15).map((d) => [
              d.staff?.full_name || resolveStaffName(staffMap, d.staff_id),
              d.name,
              d.deduction_type.replace(/_/g, " "),
              d.schedule_type.replace(/_/g, " "),
              d.calculation_mode === "fixed_amount"
                ? formatNgn(d.amount)
                : `${d.percentage_rate}% of ${d.calculation_mode === "percentage_of_basic" ? "Basic" : "Gross"}`,
              d.effective_from,
            ]),
          }
        : undefined,
    links: resolveAuthorizedLinks(
      caller,
      selfOnly
        ? ["employee_self_service"]
        : [
            { label: "Deductions & Statutory Rules", path: "/admin/hr/deductions", route: "/admin/hr/deductions", moduleId: "hr_finance" },
            { label: "Payroll Workspace", path: "/admin/hr/payroll", route: "/admin/hr/payroll", moduleId: "payroll" },
          ]
    ),
    followUpSuggestions: selfOnly
      ? ["Show my payslips", "What is my loan balance?"]
      : ["Give me a summary of this month's payroll", "Show HR financial reports"],
    sourceMeta: buildSourceMeta(
      caller,
      selfOnly ? ["hr_staff_deductions"] : ["hr_staff_deductions", "hr_payroll_rules"],
      intent.dateRange.label,
      now,
      selfOnly ? "Personal deductions strictly scoped to authenticated staff_id" : "Organization-wide deductions and configurable statutory templates"
    ),
  };
}

// ============================================================================
// TOOL 7: get_hr_financial_reports
// ============================================================================

export async function get_hr_financial_reports(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const perms = getHrPermissions(caller.role);
  if (!caller.identityVerified || !perms.view_hr_financial_reports) {
    return buildDeniedPayload(
      caller,
      intent,
      "hr_finance",
      "HR Financial Reports Restricted",
      "HR Financial Reports and payroll cost summaries are restricted to Super Admin, System Administrator, and Accounts Officer roles.",
      now,
      prefix
    );
  }

  const [runsRes, compRes, loansRes, benRes, dedRes, rulesRes] = await Promise.all([
    adapter.queryTable<HrPayrollRun>("hr_payroll_runs", { orderBy: { column: "period_year", ascending: false }, limit: 100 }),
    adapter.queryTable<HrEmployeeCompensation>("hr_employee_compensation", { limit: 300 }),
    adapter.queryTable<HrStaffLoan>("hr_staff_loans", { limit: 200 }),
    adapter.queryTable<HrStaffBenefit>("hr_staff_benefits", { limit: 200 }),
    adapter.queryTable<HrStaffDeduction>("hr_staff_deductions", { limit: 200 }),
    adapter.queryTable<HrPayrollRule>("hr_payroll_rules", { limit: 50 }),
  ]);

  if (runsRes.error) {
    return buildToolErrorPayload(caller, intent, "hr_finance", "get_hr_financial_reports", "hr_payroll_runs", runsRes.error, now, prefix);
  }

  const runs = runsRes.data || [];
  const compensations = compRes.data || [];
  const loans = loansRes.data || [];
  const benefits = benRes.data || [];
  const deductions = dedRes.data || [];
  const rules = rulesRes.data || [];

  const summary = buildHrFinancialSummary({
    payrollRuns: runs,
    compensations,
    loans,
    benefits,
    deductions,
  });

  const approvedUnpaidBenefitsTotal = roundMoney(
    benefits
      .filter((b) => b.status === "approved" && b.payment_status === "unpaid")
      .reduce((s, b) => s + Number(b.amount || 0), 0)
  );
  const postedRuns = runs.filter((r) => Boolean(r.finance_expense_id)).length;
  const postedBenefits = benefits.filter((b) => Boolean(b.finance_expense_id)).length;
  const postedLoans = loans.filter((l) => Boolean(l.finance_expense_id)).length;

  const markdown = [
    `${prefix}### HR Financial Executive Summary (Actual Persisted Records)`,
    `#### Actual Confirmed Expenditure`,
    `- **Total Paid Staff Cost:** **${formatNgn(summary.totalStaffCostPaid)}** (Paid Gross ${formatNgn(summary.totalPaidGross)} + Employer Contrib ${formatNgn(summary.totalPaidEmployerContrib)} + Direct Paid Benefits ${formatNgn(summary.totalDirectPaidBenefits)})`,
    `- **Paid Net Remuneration:** ${formatNgn(summary.totalPaidNet)} across **${summary.totalPaidRuns}** confirmed paid run(s)`,
    `- **Deductions Withheld (Paid Runs):** Statutory ${formatNgn(summary.totalStatutoryDeductions)} | Voluntary ${formatNgn(summary.totalVoluntaryDeductions)} | Loan Repayments ${formatNgn(summary.totalLoanPayrollDeductions)}`,
    `#### Current Obligations & Balances`,
    `- **Approved Unpaid Payroll Liability:** **${formatNgn(summary.approvedUnpaidPayrollTotal)}** (${summary.approvedUnpaidRunsCount} run(s))`,
    `- **Approved Unpaid Benefits/Claims:** **${formatNgn(approvedUnpaidBenefitsTotal)}** (${summary.approvedUnpaidBenefitsCount} item(s))`,
    `- **Outstanding Staff Loan Balances:** **${formatNgn(summary.outstandingStaffLoansTotal)}** (${summary.activeLoansCount} active loan(s))`,
    `- **Active Monthly Compensation Baseline:** ${formatNgn(summary.activeMonthlyPayrollCommitment)} (${summary.staffWithCompensationCount} configured staff)`,
    `#### Finance Reconciliation & Statutory Status`,
    `- **Posted to Finance \`expenses\`:** ${postedRuns} payroll run(s), ${postedBenefits} benefit/reimbursement payout(s), ${postedLoans} disbursed loan(s).`,
    `- ${formatStatutoryRulesNote(rules)}`,
    `Inspect full period/employee breakdowns and export CSV in [HR Workspace → Compensation & Finance → HR Finance Reports](/admin/hr/finance-reports).`,
  ].join("\n\n");

  return {
    status: "ok",
    intentType: "operational_report",
    moduleId: "hr_finance",
    title: "HR Financial Executive Report",
    summary: `Paid staff cost: ${formatNgn(summary.totalStaffCostPaid)}; Unpaid payroll: ${formatNgn(summary.approvedUnpaidPayrollTotal)}; Outstanding loans: ${formatNgn(summary.outstandingStaffLoansTotal)}.`,
    markdown,
    metrics: [
      { label: "Total Paid Staff Cost", value: formatNgn(summary.totalStaffCostPaid), tone: "emerald" },
      { label: "Unpaid Payroll Liability", value: formatNgn(summary.approvedUnpaidPayrollTotal), tone: summary.approvedUnpaidPayrollTotal > 0 ? "amber" : "emerald" },
      { label: "Outstanding Loans", value: formatNgn(summary.outstandingStaffLoansTotal), tone: summary.outstandingStaffLoansTotal > 0 ? "rose" : "emerald" },
      { label: "Monthly Baseline", value: formatNgn(summary.activeMonthlyPayrollCommitment), tone: "blue" },
    ],
    links: resolveAuthorizedLinks(caller, [
      { label: "HR Finance Reports", path: "/admin/hr/finance-reports", route: "/admin/hr/finance-reports", moduleId: "hr_finance" },
      { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
      { label: "Finance Expenses Ledger", path: "/admin/expenses", route: "/admin/expenses", moduleId: "expenses" },
    ]),
    followUpSuggestions: [
      "Give me a summary of this month's payroll",
      "Which staff members have outstanding loans?",
      "What is awaiting my approval?",
    ],
    sourceMeta: buildSourceMeta(
      caller,
      ["hr_payroll_runs", "hr_employee_compensation", "hr_staff_loans", "hr_staff_benefits", "hr_staff_deductions", "hr_payroll_rules"],
      intent.dateRange.label,
      now,
      "Deterministic HR Financial executive aggregation (actual persisted records)"
    ),
  };
}

// ============================================================================
// TOOL 8: get_hr_attention_summary ("What is awaiting my approval?" / "Which HR activities require my attention?")
// ============================================================================

export async function get_hr_attention_summary(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  if (!caller.identityVerified) {
    return buildDeniedPayload(caller, intent, "hr", "Identity Verification Required", "Please refresh your staff profile before querying HR action queues.", now, prefix);
  }

  const perms = getHrPermissions(caller.role);
  const queriedTables: string[] = [];
  const actionLines: string[] = [];
  const metrics: Array<{ label: string; value: string | number; tone: "amber" | "emerald" | "blue" | "slate" | "red" }> = [];
  const links: SuiteLinkItem[] = [];

  // 1. HR Financial Queues (strictly ONLY for roles holding view_hr_finance)
  if (perms.view_hr_finance) {
    queriedTables.push("hr_payroll_runs", "hr_staff_loans", "hr_staff_benefits");
    const [runsRes, loansRes, benRes] = await Promise.all([
      adapter.queryTable<HrPayrollRun>("hr_payroll_runs", { limit: 100 }),
      adapter.queryTable<HrStaffLoan>("hr_staff_loans", { limit: 200 }),
      adapter.queryTable<HrStaffBenefit>("hr_staff_benefits", { limit: 200 }),
    ]);

    if (runsRes.error) {
      return buildToolErrorPayload(caller, intent, "hr_finance", "get_hr_attention_summary", "hr_payroll_runs", runsRes.error, now, prefix);
    }

    const runs = runsRes.data || [];
    const loans = loansRes.data || [];
    const benefits = benRes.data || [];

    const inReviewRuns = runs.filter((r) => r.status === "in_review");
    const unpaidApprovedRuns = runs.filter((r) => r.status === "approved" && r.payment_status === "unpaid");
    const pendingLoans = loans.filter((l) => l.status === "pending");
    const undisbursedLoans = loans.filter((l) => l.status === "approved");
    const pendingBenefits = benefits.filter((b) => b.status === "pending");
    const unpaidBenefits = benefits.filter((b) => b.status === "approved" && b.payment_status === "unpaid");

    if (perms.approve_payroll) {
      const total = roundMoney(inReviewRuns.reduce((s, r) => s + Number(r.total_net_pay || 0), 0));
      actionLines.push(
        `- **Payroll Runs Awaiting Your Approval (\`in_review\`):** **${inReviewRuns.length}** (${formatNgn(total)} net)`
      );
      metrics.push({ label: "Payroll to Approve", value: inReviewRuns.length, tone: inReviewRuns.length > 0 ? "amber" : "emerald" });
    }
    if (perms.confirm_payroll_payment) {
      const total = roundMoney(unpaidApprovedRuns.reduce((s, r) => s + Number(r.total_net_pay || 0), 0));
      actionLines.push(
        `- **Approved Payroll Awaiting Payment Confirmation:** **${unpaidApprovedRuns.length}** (${formatNgn(total)} net)`
      );
      metrics.push({ label: "Unpaid Payroll Runs", value: unpaidApprovedRuns.length, tone: unpaidApprovedRuns.length > 0 ? "amber" : "emerald" });
    }
    if (perms.approve_loans_benefits) {
      actionLines.push(
        `- **Staff Loan Applications Pending Review:** **${pendingLoans.length}** | **Benefit / Reimbursement Claims Pending:** **${pendingBenefits.length}**`
      );
      metrics.push({ label: "Loans/Claims Pending", value: pendingLoans.length + pendingBenefits.length, tone: pendingLoans.length + pendingBenefits.length > 0 ? "amber" : "emerald" });
    }
    if (perms.disburse_loans_benefits) {
      actionLines.push(
        `- **Finance Disbursements Ready:** **${undisbursedLoans.length}** approved loan(s) awaiting disbursement • **${unpaidBenefits.length}** approved benefit/reimbursement(s) awaiting payout`
      );
      metrics.push({ label: "Ready Disbursements", value: undisbursedLoans.length + unpaidBenefits.length, tone: undisbursedLoans.length + unpaidBenefits.length > 0 ? "blue" : "emerald" });
    }

    links.push(
      { label: "HR Financial Overview", path: "/admin/hr/finance-overview", route: "/admin/hr/finance-overview", moduleId: "hr_finance" },
      { label: "Payroll Workspace", path: "/admin/hr/payroll", route: "/admin/hr/payroll", moduleId: "payroll" }
    );
  }

  // 2. Operational HR Queues (Leave & Attendance Corrections — strictly ONLY for roles holding those permissions)
  if (perms.review_decide_leave_requests || perms.manage_attendance_records) {
    queriedTables.push("hr_leave_requests", "hr_attendance_corrections");
    const [leaveRes, corrRes] = await Promise.all([
      perms.review_decide_leave_requests
        ? adapter.queryTable("hr_leave_requests", { limit: 200 })
        : Promise.resolve({ data: [], error: null }),
      perms.manage_attendance_records
        ? adapter.queryTable("hr_attendance_corrections", { limit: 200 })
        : Promise.resolve({ data: [], error: null }),
    ]);

    const pendingLeaves = (leaveRes.data || []).filter(
      (l: any) => l.status === "pending" || l.status === "correction_requested"
    );
    const pendingCorrections = (corrRes.data || []).filter((c: any) => c.status === "pending");

    if (perms.review_decide_leave_requests) {
      actionLines.push(`- **Leave Requests Awaiting Review:** **${pendingLeaves.length}**`);
      metrics.push({ label: "Pending Leave", value: pendingLeaves.length, tone: pendingLeaves.length > 0 ? "amber" : "emerald" });
      links.push({ label: "Leave Management", path: "/admin/hr/leave", route: "/admin/hr/leave", moduleId: "hr" });
    }
    if (perms.manage_attendance_records) {
      actionLines.push(`- **Attendance Corrections Pending:** **${pendingCorrections.length}**`);
      links.push({ label: "Attendance", path: "/admin/hr/attendance", route: "/admin/hr/attendance", moduleId: "hr" });
    }
  }

  // 3. Ordinary staff self-service queue
  if (actionLines.length === 0) {
    queriedTables.push("hr_leave_requests", "hr_staff_loans", "hr_staff_benefits");
    const [leaveRes, loanRes, benRes, staffRes] = await Promise.all([
      adapter.queryTable("hr_leave_requests", { limit: 100 }),
      adapter.queryTable<HrStaffLoan>("hr_staff_loans", { limit: 100 }),
      adapter.queryTable<HrStaffBenefit>("hr_staff_benefits", { limit: 100 }),
      adapter.queryTable("staff_profiles", { limit: 200 }),
    ]);
    const callerStaffId = resolveCallerStaffId(caller, staffRes.data || []);
    const ownPendingLeaves = (leaveRes.data || []).filter(
      (l: any) => (l.staff_id === callerStaffId || l.staff_profile_id === callerStaffId) && l.status === "pending"
    );
    const ownPendingLoans = (loanRes.data || []).filter(
      (l) => l.staff_id === callerStaffId && l.status === "pending"
    );
    const ownPendingBenefits = (benRes.data || []).filter(
      (b) => b.staff_id === callerStaffId && b.status === "pending"
    );

    actionLines.push(
      `- **Your Pending Leave Requests:** **${ownPendingLeaves.length}**`,
      `- **Your Pending Loan / Advance Applications:** **${ownPendingLoans.length}**`,
      `- **Your Pending Reimbursement / Benefit Claims:** **${ownPendingBenefits.length}**`,
      `- Your role (**${caller.roleLabel}**) does not have management approval queues. Track all personal requests in [My Staff Portal](/admin/hr/portal).`
    );
    metrics.push(
      { label: "My Pending Leave", value: ownPendingLeaves.length, tone: "blue" },
      { label: "My Pending Loans", value: ownPendingLoans.length, tone: "blue" },
      { label: "My Pending Claims", value: ownPendingBenefits.length, tone: "blue" }
    );
    links.push({ label: "My Staff Portal", path: "/admin/hr/portal", route: "/admin/hr/portal", moduleId: "employee_self_service" });
  }

  const markdown = [
    `${prefix}### HR Activities & Approvals Requiring Attention (${caller.roleLabel})`,
    actionLines.join("\n"),
  ].join("\n\n");

  return {
    status: "ok",
    intentType: "operational_report",
    moduleId: perms.view_hr_finance ? "hr_finance" : "hr",
    title: "HR Attention & Approval Queue",
    summary: `Permission-scoped HR action summary prepared for ${caller.roleLabel}.`,
    markdown,
    metrics: metrics.slice(0, 4),
    links: resolveAuthorizedLinks(caller, links),
    followUpSuggestions: perms.view_hr_finance
      ? ["Give me a summary of this month's payroll", "Which staff members have outstanding loans?", "Show HR financial reports"]
      : ["Show my payslips", "Who is on leave in the next 3 weeks?"],
    sourceMeta: buildSourceMeta(
      caller,
      Array.from(new Set(queriedTables)),
      intent.dateRange.label,
      now,
      `Role-scoped HR queues for ${caller.roleLabel}`
    ),
  };
}

// ============================================================================
// UNIFIED HR FINANCE TOOL DISPATCHER
// ============================================================================

export async function handleHrFinanceAssistantQuery(
  intent: ClassifiedIntent,
  caller: AssistantCallerContext,
  adapter: HrFinanceToolAdapter,
  now: Date,
  prefix = ""
): Promise<AssistantResponsePayload> {
  const sub = intent.subIntent || "";
  const q = intent.normalizedQuery.toLowerCase();

  if (sub === "hr_attention" || /\b(hr activities|hr.*require my attention|hr.*awaiting my approval)\b/.test(q)) {
    return get_hr_attention_summary(intent, caller, adapter, now, prefix);
  }
  if (sub === "payroll_approvals" || /\b(unpaid payroll|owing in.*payroll|payroll.*awaiting|pending payroll)\b/.test(q)) {
    return get_pending_payroll_approvals(intent, caller, adapter, now, prefix);
  }
  if (sub === "loans" || /\b(loan|loans|salary advance|advances|repayment|repayments)\b/.test(q)) {
    return get_staff_loan_balances(intent, caller, adapter, now, prefix);
  }
  if (sub === "benefits" || /\b(reimbursement|reimbursements|benefit|benefits|welfare|bonus|bonuses)\b/.test(q)) {
    return get_pending_benefit_requests(intent, caller, adapter, now, prefix);
  }
  if (sub === "deductions" || /\b(deduction|deductions|statutory rule|statutory template|paye|pension|nhf|nhis)\b/.test(q)) {
    return get_employee_deductions(intent, caller, adapter, now, prefix);
  }
  if (sub === "compensation" || /\b(compensation|salary structure|salaries|salary|remuneration|pay grade)\b/.test(q)) {
    return get_employee_compensation(intent, caller, adapter, now, prefix);
  }
  if (sub === "hr_finance_reports" || /\b(hr financial report|hr finance report|total staff cost|payroll cost trend)\b/.test(q)) {
    return get_hr_financial_reports(intent, caller, adapter, now, prefix);
  }

  return get_payroll_summary(intent, caller, adapter, now, prefix);
}
