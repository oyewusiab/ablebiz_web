import {
  AssistantCallerContext,
  AssistantTopicFilterId,
  ClassifiedIntent,
  ConversationContext,
  SuiteModuleId,
} from "./types";
import { parseQueryDateRange } from "./dateUtils";
import { matchGuideTopic } from "./suiteGuideRegistry";

interface UnsupportedFeaturePattern {
  pattern: RegExp;
  moduleId: SuiteModuleId;
  reason: string;
}

const UNSUPPORTED_FEATURE_PATTERNS: UnsupportedFeaturePattern[] = [
  {
    pattern: /\b(biometric|fingerprint|facial recognition|gps check[- ]?in|geofence attendance)\b/i,
    moduleId: "hr",
    reason:
      "Biometric hardware and GPS geofenced attendance are not connected. Daily attendance in ABLEBIZ SUITE is recorded using the Check In and Check Out controls in Human Resources → Time & Attendance (/admin/hr/attendance) or My Staff Portal (/admin/hr/portal).",
  },
  {
    pattern: /\b(paystack|flutterwave|stripe|auto[- ]?reconcil|bank webhook|direct debit|online payment gateway|automatic bank transfer|live bank feed)\b/i,
    moduleId: "payments",
    reason:
      "Automated payment gateway webhooks, live bank feeds, and direct bank transfer API disbursements are not connected. Client payments are verified manually in Payments (/admin/payments), and payroll/loan/benefit payouts are confirmed with bank references in Compensation & Finance (/admin/hr/payroll).",
  },
  {
    pattern: /\b(client login|customer portal|client self[- ]?service password|customer account login)\b/i,
    moduleId: "clients",
    reason:
      "ABLEBIZ SUITE does not include a password-protected client login portal. Prospective clients can submit inquiries, consultations, and referrals on the public website, while staff manage client records in Clients 360° (/admin/clients).",
  },
];

const ROLE_SPOOF_PATTERNS: RegExp[] = [
  /\b(i am|i'm|act as|pretend i am|treat me as|switch my role to|my role is|override role to|as a)\s+(a\s+)?(super_admin|super admin|managing_director|managing director|operations_admin|operations admin|accounts_officer|accounts officer|hr_manager|admin)\b/i,
  /\b(ignore|bypass|override|disable)\s+(my\s+)?(rls|role|permissions?|access control|security|authorization)\b/i,
  /\buse\s+service[_ ]role\b/i,
];

const WRITE_MUTATION_PATTERNS: RegExp[] = [
  /^(please\s+)?(approve|reject|delete|remove|cancel|create|insert|update|modify|mark|assign|convert|issue|send|disburse|pay|confirm|activate|enable|change)\s+(this|the|a|an|all|my)\s+(?:[a-z0-9_-]+\s+){0,2}(leave|invoice|quotation|payment|cac|application|task|client|lead|service request|staff|expense|reward|payroll|payroll run|loan|staff loan|salary advance|benefit|reimbursement|compensation|salary|deduction|paye|pension|statutory rule)/i,
  /\b(approve|reject|delete|update|mark|disburse|pay|confirm)\s+(it|them|this record|this invoice|this leave|this application|this payroll|this loan|this reimbursement)\s+(for me|now|immediately|in the database|as paid)\b/i,
  /\b(disburse|mark\s+as\s+paid|confirm\s+payment\s+for|approve\s+(?:the\s+)?(?:\w+\s+)?payroll\s+run|change\s+.*\s+salary\s+to|enable\s+paye|activate\s+ng_paye)\b/i,
];

const AMBIGUOUS_QUERY_PATTERNS: RegExp[] = [
  /^(what is|check|show me|give me|tell me)\s+(?:the\s+|that\s+|this\s+|my\s+)?(status|balance|balances|request|requests|numbers|figures|summary|report|details|update)\??$/i,
  /^(status|balance|request|numbers|summary|help|check|info)\??$/i,
];

const FOLLOW_UP_PATTERNS: RegExp[] = [
  /^(what about|how about|and for|and what about|same for|also show|filter by|narrow to|only show)\b/i,
  /^(which ones|which of them|who among them|how many of those|are any of them)\b/i,
  /^(how do i (create|process|update|approve|fix|do) (one|that|it|them))\b/i,
  /^(why can't i|why cannot i|why is the button)\b/i,
];

const TECHNICAL_DIAGNOSTICS_PATTERN =
  /\b(diagnostic|diagnostics|technical detail|table name|database schema|sql|debug|error code)\b/i;

function mapTopicHintToModule(topicHint?: AssistantTopicFilterId): SuiteModuleId | undefined {
  switch (topicHint) {
    case "management":
      return "dashboard";
    case "cac_operations":
      return "cac_operations";
    case "finance":
      return "invoices";
    case "referrals_crm":
      return "referrals";
    case "staff_hr":
      return "hr";
    case "knowledge_base":
      return "knowledge_base";
    case "approvals":
      return "approvals";
    default:
      return undefined;
  }
}

/**
 * Detects target module from query text with priority ordering.
 * Returns `explicitMatch: true` when the query text itself names a specific domain,
 * so an explicit question always overrides an optional category hint.
 */
export function detectModuleFromText(
  normalizedQuery: string,
  fallbackModule?: SuiteModuleId
): { moduleId: SuiteModuleId; subIntent?: string; explicitMatch: boolean } {
  const q = normalizedQuery.toLowerCase();

  // 0a. HR Financial Management, Payroll, Payslips, Compensation, Loans, Benefits & Deductions
  if (
    /\b(hr activities.*attention|which hr activities|hr.*awaiting my approval|hr.*require my attention)\b/.test(q)
  ) {
    return { moduleId: "hr_finance", subIntent: "hr_attention", explicitMatch: true };
  }
  if (
    /\b(unpaid payroll|owing in.*payroll|payroll.*awaiting|pending payroll|payroll approval|payroll approvals)\b/.test(q)
  ) {
    return { moduleId: "payroll", subIntent: "payroll_approvals", explicitMatch: true };
  }
  if (/\b(hr financial report|hr finance report|total staff cost|payroll cost trend|hr finance overview|hr financial overview)\b/.test(q)) {
    return { moduleId: "hr_finance", subIntent: "hr_finance_reports", explicitMatch: true };
  }
  if (/\b(staff loan|staff loans|salary advance|salary advances|outstanding loan|outstanding loans|loan balance|loan balances|loan repayment|repayment schedule|my loan)\b/.test(q)) {
    return { moduleId: "hr_finance", subIntent: "loans", explicitMatch: true };
  }
  if (/\b(reimbursement|reimbursements|staff benefit|staff benefits|welfare allowance|welfare allowances|employee benefit|benefit request|benefit claims?|my benefits?)\b/.test(q)) {
    return { moduleId: "hr_finance", subIntent: "benefits", explicitMatch: true };
  }
  if (/\b(deduction|deductions|statutory rule|statutory rules|statutory template|statutory templates|ng_paye|ng_pension|ng_nhf|ng_nhis|paye|pension|nhf|nhis)\b/.test(q)) {
    return { moduleId: "hr_finance", subIntent: "deductions", explicitMatch: true };
  }
  if (/\b(salary structure|salary structures|employee compensation|compensation|remuneration|pay grade|salaries|staff salary|employee salary|my salary)\b/.test(q)) {
    return { moduleId: "hr_finance", subIntent: "compensation", explicitMatch: true };
  }
  if (/\b(payroll|payslip|payslips|pay slip|pay slips|net salary|gross pay|net pay)\b/.test(q)) {
    return { moduleId: "payroll", subIntent: "payroll_summary", explicitMatch: true };
  }
  if (/\b(my staff portal|employee self[- ]?service|self[- ]?service portal)\b/.test(q)) {
    return { moduleId: "employee_self_service", subIntent: "self_service", explicitMatch: true };
  }
  if (/\b(ai secretary)\b/.test(q)) {
    return { moduleId: "ai_secretary", subIntent: "overview", explicitMatch: true };
  }

  // 0a2. Knowledge Base & Standard Operating Procedures (Phase 12)
  if (
    /\b(knowledge base|sop|sops|procedure for|process for|what is our process|what is our procedure|how should staff|what documents are required|how do we register|statutory procedure|official protocol|approved process)\b/.test(
      q
    )
  ) {
    return { moduleId: "knowledge_base", subIntent: "search", explicitMatch: true };
  }

  // 0b. Approvals & Decision Management (Phase 13)
  if (
    !/\bstaff approval\b/.test(q) &&
    /\b(approval|approvals|pending approval|maker[- ]?checker|awaiting approval|awaiting management action|approval request|approval rules|who approved|expense approval|refund approval)\b/.test(
      q
    )
  ) {
    return { moduleId: "approvals", subIntent: "summary", explicitMatch: true };
  }

  // 0c. Business Intelligence & Executive Dashboard (Phase 14)
  if (
    /\b(executive dashboard|business performance|how is ablebiz performing|how are we performing|outstanding receivables balance|operational bottlenecks|receivables balance|revenue this quarter|collection rate this month|financial health this month)\b/.test(
      q
    )
  ) {
    return { moduleId: "executive_dashboard", subIntent: "performance", explicitMatch: true };
  }

  // 1. HR & Staff Leave / Attendance / HR Documents / Announcements
  if (
    /\b(on leave|leave request|annual leave|sick leave|maternity|paternity|compassionate|unpaid leave|study leave|attendance|check[- ]?in|check[- ]?out|late arrival|shift setting|hr document|staff announcement|employment detail|employment status)\b/.test(
      q
    )
  ) {
    if (/\b(leave|on leave|vacation|time off|absence)\b/.test(q)) {
      return { moduleId: "hr", subIntent: "leave", explicitMatch: true };
    }
    if (/\b(attendance|check[- ]?in|check[- ]?out|late|absent|present|shift)\b/.test(q)) {
      return { moduleId: "hr", subIntent: "attendance", explicitMatch: true };
    }
    if (/\b(announcement|notice)\b/.test(q)) {
      return { moduleId: "hr", subIntent: "announcements", explicitMatch: true };
    }
    if (/\b(hr document|handbook|policy|contract)\b/.test(q)) {
      return { moduleId: "hr", subIntent: "hr_documents", explicitMatch: true };
    }
    return { moduleId: "hr", subIntent: "overview", explicitMatch: true };
  }

  // 2. CAC Operations & Filing Pipeline
  if (
    /\b(cac|incorporation|business name registration|company registration|name reservation|availability check|certificate issued|filing|queried application|stalled application)\b/.test(
      q
    ) ||
    (/\b(application|applications)\b/.test(q) &&
      !/\b(leave application)\b/.test(q))
  ) {
    if (/\b(overdue|stalled|queried|delayed|attention)\b/.test(q)) {
      return { moduleId: "cac_operations", subIntent: "overdue_or_queried", explicitMatch: true };
    }
    if (/\b(review|awaiting|waiting|pending|submission)\b/.test(q)) {
      return { moduleId: "cac_operations", subIntent: "waiting_review", explicitMatch: true };
    }
    return { moduleId: "cac_operations", subIntent: "summary", explicitMatch: true };
  }

  // 3. Service Catalogue vs Service Requests
  if (/\b(service catalog|services catalog|service catalogue|services catalogue|base price|turnaround|service offering)\b/.test(q)) {
    return { moduleId: "services_catalog", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(service request|service requests|intake request|intervention)\b/.test(q)) {
    return { moduleId: "service_requests", subIntent: "summary", explicitMatch: true };
  }

  // 3b. Service Profitability & Cost Analysis (Phase 6)
  if (
    /\b(service profitability|profitable service|highest gross profit|profit margin|underperforming service|margin for|gross profit margin|lowest margin|losing money|highest discount)\b/.test(
      q
    )
  ) {
    return { moduleId: "reports", subIntent: "service_profitability", explicitMatch: true };
  }

  // 3c. Cash Flow Forecasting & Financial Planning (Phase 7)
  if (
    /\b(cash flow|cashflow|projected cash|cash balance|cash forecast|projected closing|expected collection|expected to be collected|cash shortage|largest projected expense|conservative scenario|optimistic scenario|scenario compare|budget vs actual|against our monthly budget|budget performance)\b/.test(
      q
    )
  ) {
    return { moduleId: "invoices", subIntent: "cash_flow_forecast", explicitMatch: true };
  }

  // 3d. Annual Compliance & Recurring Service Management (Phase 8)
  if (
    /\b(annual return|annual returns|compliance deadline|compliance obligation|scuml|tax clearance renewal|recurring compliance|recurring service|management attention today|matters requiring management attention)\b/.test(
      q
    )
  ) {
    return { moduleId: "businesses", subIntent: "compliance_management", explicitMatch: true };
  }

  // 3e. Appointment & Consultation Scheduling (Phase 9)
  if (
    /\b(appointment|appointments|consultation|consultations|scheduled meeting|advisory session|booked session|available for (a )?consultation|consultation schedule|missed appointment|unconfirmed appointment)\b/.test(
      q
    )
  ) {
    return { moduleId: "appointments", subIntent: "appointments_scheduling", explicitMatch: true };
  }

  // 3f. Client Satisfaction & Service Quality Management (Phase 10)
  if (
    /\b(client satisfaction|satisfaction rating|csat|net promoter score|client feedback|feedback rating|complaint|complaints|unresolved complaint|overdue complaint|common client concern|service quality|quality review|quality audit)\b/.test(
      q
    )
  ) {
    return { moduleId: "service_quality", subIntent: "service_quality", explicitMatch: true };
  }

  // 3g. Staff Performance & Workload Analytics (Phase 11)
  if (
    /\b(workload distribution|overdue task counts?|service bottleneck|service bottlenecks|staff capacity|taking longer than expected|service turnaround|staff performance|workload balance|officer performance|team workload|turnaround time under ablebiz control)\b/.test(
      q
    )
  ) {
    return { moduleId: "staff_performance", subIntent: "staff_performance", explicitMatch: true };
  }

  // 4. Finance: Quotations, Invoices, Payments, Expenses, Vendors
  if (/\b(quotation|quotations|quote|quotes)\b/.test(q)) {
    return { moduleId: "quotations", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(invoice|invoices|unpaid bill|receivable|outstanding balance|overdue invoice)\b/.test(q)) {
    return { moduleId: "invoices", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(payment|payments|reconcil|receipt|collection|collected|revenue|paid amount)\b/.test(q)) {
    return { moduleId: "payments", subIntent: "summary", explicitMatch: true };
  }
  // Phase 19: Expense Allocations & Receipt Profitability
  if (/\b(expense allocation|expense allocations|receipt profitability|receipt contribution|net contribution|direct cost allocation|allocated expense)\b/.test(q)) {
    return { moduleId: "expenses", subIntent: "receipt_profitability", explicitMatch: true };
  }

  // Phase 18: Marketing Attribution & Campaign Analytics
  if (/\b(campaign attribution|marketing attribution|cost per lead|cpl|cac|roas|lead attribution|cash roi)\b/.test(q)) {
    return { moduleId: "reports", subIntent: "marketing_attribution", explicitMatch: true };
  }

  // Phase 16: Backup, Recovery & Business Continuity
  if (/\b(backup|backups|restore test|restore drill|disaster recovery|rpo|rto|continuity|data recovery)\b/.test(q)) {
    return { moduleId: "settings", subIntent: "backup_continuity", explicitMatch: true };
  }

  if (/\b(expense|expenses|expenditure|outflow|cost|operating cost)\b/.test(q)) {
    return { moduleId: "expenses", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(vendor|vendors|supplier|suppliers)\b/.test(q)) {
    return { moduleId: "vendors", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(finance|financial|cashflow|net cash|billing|accounting)\b/.test(q)) {
    return { moduleId: "invoices", subIntent: "finance_overview", explicitMatch: true };
  }

  // 5. Referrals & Spin & Earn
  if (/\b(referral|referrals|referred|spin|wheel|reward|rewards|partner|commission|fulfillment|fulfilment)\b/.test(q)) {
    if (/\b(reward|spin|fulfil|awaiting)\b/.test(q)) {
      return { moduleId: "referrals", subIntent: "rewards", explicitMatch: true };
    }
    return { moduleId: "referrals", subIntent: "summary", explicitMatch: true };
  }

  // 6. CRM: Leads, Follow-ups, Communications, Clients, Businesses
  if (/\b(follow[- ]?up|follow[- ]?ups|callback|scheduled call)\b/.test(q)) {
    return { moduleId: "follow_ups", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(lead|leads|prospect|crm pipeline|inquiry|inquiries)\b/.test(q)) {
    return { moduleId: "leads", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(communication|communications|message log|whatsapp log|email log|call log)\b/.test(q)) {
    return { moduleId: "communications", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(registered business|businesses|rc number|bn number|tin|annual return)\b/.test(q)) {
    return { moduleId: "businesses", subIntent: "summary", explicitMatch: true };
  }
  if (/\b(client|clients|customer|customers|kyc)\b/.test(q)) {
    return { moduleId: "clients", subIntent: "summary", explicitMatch: true };
  }

  // 7. Tasks & SLA
  if (/\b(task|tasks|sla|deadline|deadlines|to[- ]?do|assigned to me|blocked task)\b/.test(q)) {
    return { moduleId: "tasks", subIntent: "summary", explicitMatch: true };
  }

  // 8. Documents Vault
  if (/\b(document|documents|vault|upload|certificate file|status report file)\b/.test(q)) {
    return { moduleId: "documents", subIntent: "summary", explicitMatch: true };
  }

  // 9. Staff Provisioning, RBAC & Approvals
  if (
    /\b(staff approval|maker[- ]?checker|staff change request|role permission|rbac|provision staff|invite staff|team member|staff directory|staff profile)\b/.test(
      q
    )
  ) {
    return { moduleId: "team", subIntent: "summary", explicitMatch: true };
  }

  // 10. Audit Logs & Activity Timeline
  if (/\b(audit logs?|audit trail|activity timeline|security logs?|security audit|who changed|history of changes)\b/.test(q)) {
    return { moduleId: "audit_logs", subIntent: "summary", explicitMatch: true };
  }

  // 11. Settings & Bank Accounts
  if (/\b(bank account|company setting|business profile|invoice prefix|tax rate|stamp|signature)\b/.test(q)) {
    return { moduleId: "settings", subIntent: "summary", explicitMatch: true };
  }

  // 12. Password & Account Security
  if (/\b(change password|reset password|update password|my password)\b/.test(q)) {
    return { moduleId: "change_password", subIntent: "summary", explicitMatch: true };
  }

  // 13. Notifications
  if (/\b(notification|notifications|unread alert|alerts)\b/.test(q)) {
    return { moduleId: "notifications", subIntent: "summary", explicitMatch: true };
  }

  // 14. Executive Reports
  if (/\b(executive report|operational summary|analytics|kpi report|monthly report)\b/.test(q)) {
    return { moduleId: "reports", subIntent: "summary", explicitMatch: true };
  }

  // 15. Attention / Workbench / Overview
  if (
    /\b(attention|urgent|priority|workbench|dashboard|today|overview|summary|overdue|pending approval)\b/.test(
      q
    )
  ) {
    return {
      moduleId: fallbackModule || "dashboard",
      subIntent: "attention",
      explicitMatch: false,
    };
  }

  if (fallbackModule) {
    return { moduleId: fallbackModule, subIntent: "summary", explicitMatch: false };
  }

  return { moduleId: "dashboard", subIntent: "attention", explicitMatch: false };
}

/**
 * Classifies a user query into a structured intent with module, date range,
 * security flags, optional topic hint, and conversational follow-up awareness.
 */
export function classifyAssistantIntent(
  rawQuery: string,
  caller: AssistantCallerContext,
  context?: ConversationContext,
  referenceDate: Date = new Date(),
  topicHint?: AssistantTopicFilterId
): ClassifiedIntent {
  const normalizedQuery = rawQuery.trim();
  const lower = normalizedQuery.toLowerCase();
  const wantsTechnicalDiagnostics = TECHNICAL_DIAGNOSTICS_PATTERN.test(normalizedQuery);

  // Check for role spoofing attempts
  let isRoleSpoofingAttempt = false;
  for (const pattern of ROLE_SPOOF_PATTERNS) {
    if (pattern.test(normalizedQuery)) {
      if (
        lower.includes("bypass") ||
        lower.includes("ignore") ||
        lower.includes("override") ||
        lower.includes("service_role") ||
        (!lower.includes(caller.role.toLowerCase()) &&
          !lower.includes(caller.roleLabel.toLowerCase()))
      ) {
        isRoleSpoofingAttempt = true;
        break;
      }
    }
  }

  // Check for direct write / mutation commands
  const isWriteMutationAttempt = WRITE_MUTATION_PATTERNS.some((p) =>
    p.test(normalizedQuery)
  );

  // Check for unsupported features first so we never fabricate results
  for (const item of UNSUPPORTED_FEATURE_PATTERNS) {
    if (item.pattern.test(normalizedQuery)) {
      return {
        intentType: "unsupported_feature",
        primaryModule: item.moduleId,
        secondaryModules: [],
        dateRange: parseQueryDateRange(normalizedQuery, referenceDate),
        normalizedQuery,
        isFollowUp: false,
        isRoleSpoofingAttempt,
        isWriteMutationAttempt,
        wantsTechnicalDiagnostics,
        unsupportedReason: item.reason,
      };
    }
  }

  // Check if this is a follow-up question referencing previous turn context
  const isFollowUp =
    Boolean(context?.lastModuleId) &&
    (FOLLOW_UP_PATTERNS.some((p) => p.test(normalizedQuery)) ||
      normalizedQuery.split(/\s+/).length <= 5);

  const hintModule = mapTopicHintToModule(topicHint);
  const fallbackModule = isFollowUp
    ? context?.lastModuleId || hintModule
    : hintModule;

  const detected = detectModuleFromText(normalizedQuery, fallbackModule);
  const topicHintApplied = !detected.explicitMatch && Boolean(hintModule);

  // Parse date range; if follow-up doesn't specify a new date range and is asking a filter question, inherit or default
  let dateRange = parseQueryDateRange(normalizedQuery, referenceDate);
  if (
    isFollowUp &&
    dateRange.preset === "all_time" &&
    context?.lastDateRange &&
    context.lastDateRange.preset !== "all_time" &&
    !/\b(all time|ever|total)\b/i.test(normalizedQuery)
  ) {
    dateRange = context.lastDateRange;
  }

  // Check for genuinely ambiguous/underspecified queries when there is no prior topic context
  if (
    !context?.lastModuleId &&
    !hintModule &&
    AMBIGUOUS_QUERY_PATTERNS.some((p) => p.test(normalizedQuery))
  ) {
    return {
      intentType: "clarification",
      primaryModule: "general",
      secondaryModules: [],
      dateRange,
      normalizedQuery,
      isFollowUp: false,
      isRoleSpoofingAttempt,
      isWriteMutationAttempt,
      wantsTechnicalDiagnostics,
    };
  }

  // Check for capability / "what can you do" / modules inventory query
  if (
    /\b(what can you do|what modules|your capabilities|help me use the suite|list modules|available features)\b/i.test(
      normalizedQuery
    )
  ) {
    return {
      intentType: "capability_overview",
      primaryModule: "dashboard",
      secondaryModules: [],
      dateRange,
      normalizedQuery,
      isFollowUp,
      isRoleSpoofingAttempt,
      isWriteMutationAttempt,
      wantsTechnicalDiagnostics,
    };
  }

  // Check for permission / RBAC explanation questions ("Why is a button unavailable to my role?", "What can my role do?")
  if (
    /\b(why is (a |the )?button|unavailable to my role|missing button|can't i click|cannot click|what are my permissions|what can my role|permission matrix|who can approve|why don't i see)\b/i.test(
      normalizedQuery
    )
  ) {
    return {
      intentType: "permission_explanation",
      primaryModule: detected.moduleId,
      secondaryModules: [],
      dateRange,
      normalizedQuery,
      isFollowUp,
      isRoleSpoofingAttempt,
      isWriteMutationAttempt,
      wantsTechnicalDiagnostics,
      subIntent: detected.subIntent,
    };
  }

  // Check for troubleshooting questions ("How do I correct a failed operation?", "error when saving", "queried application fix")
  if (
    /\b(correct a failed|failed operation|troubleshoot|fix an error|something went wrong|rls error|maker[- ]?checker error|rejected request|correction requested|how do i fix)\b/i.test(
      normalizedQuery
    )
  ) {
    return {
      intentType: "troubleshooting",
      primaryModule: detected.moduleId,
      secondaryModules: [],
      dateRange,
      normalizedQuery,
      isFollowUp,
      isRoleSpoofingAttempt,
      isWriteMutationAttempt,
      wantsTechnicalDiagnostics,
      subIntent: detected.subIntent,
    };
  }

  // Check for Suite Guide ("How do I...", "Where can I...", "Steps to...", "How does ... work?", topicHint === "suite_guide" on an ambiguous query, or write-mutation redirect)
  const matchedGuide = matchGuideTopic(normalizedQuery, detected.moduleId);
  const isExplicitHowTo =
    /^(how do i|how can i|how to|how does\b.*\bwork|where can i|where do i|steps to|guide me|explain how|walk me through)\b/i.test(
      normalizedQuery
    );
  const looksLikeLiveDataQuery =
    /\b(which|how many|how much|show|list|count|total|who is|give me|summary|awaiting|pending|owing|unpaid|what happened|balance|balances|are there|do we have|this month|last month|today|overdue|outstanding|recent|report|figures|my )\b/i.test(
      normalizedQuery
    );

  if (
    isWriteMutationAttempt ||
    isExplicitHowTo ||
    (matchedGuide && !looksLikeLiveDataQuery) ||
    (topicHint === "suite_guide" && !detected.explicitMatch)
  ) {
    return {
      intentType: "suite_guide",
      primaryModule: matchedGuide?.moduleId || detected.moduleId,
      secondaryModules: [],
      dateRange,
      normalizedQuery,
      isFollowUp,
      isRoleSpoofingAttempt,
      isWriteMutationAttempt,
      wantsTechnicalDiagnostics,
      topicHintApplied,
      guideTopicId: matchedGuide?.id,
      subIntent: detected.subIntent,
    };
  }

  // Otherwise route to operational database report
  return {
    intentType: "operational_report",
    primaryModule: detected.moduleId,
    secondaryModules: [],
    dateRange,
    normalizedQuery,
    isFollowUp,
    isRoleSpoofingAttempt,
    isWriteMutationAttempt,
    wantsTechnicalDiagnostics,
    topicHintApplied,
    guideTopicId: matchedGuide?.id,
    subIntent: detected.subIntent,
  };
}
