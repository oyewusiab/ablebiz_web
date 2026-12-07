import {
  Banknote,
  BarChart3,
  Calculator,
  Calendar,
  CheckSquare,
  ChevronRight,
  Clock,
  FileText,
  Gift,
  LayoutDashboard,
  Megaphone,
  MinusCircle,
  Settings,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  getAuthorizedHrCategories,
  getHrCategoryForTab,
  type HrManagementTab,
  type HrNavigationCategoryId,
  type HrPortalTab,
} from "../../lib/hrPermissions";

export interface HrNavBadges {
  leave?: number;
  attendance?: number;
  finance?: number;
  payroll?: number;
  benefits?: number;
  loans?: number;
  responsibilities?: number;
  announcements?: number;
}

const CATEGORY_ICON: Record<HrNavigationCategoryId, any> = {
  overview: LayoutDashboard,
  people: Users,
  finance: Banknote,
  time: Clock,
  admin: Settings,
};

const MANAGEMENT_TAB_CONFIG: Record<
  HrManagementTab,
  { label: string; description: string; icon: any }
> = {
  overview: {
    label: "HR Overview",
    description: "Workforce KPIs, milestones & approvals",
    icon: LayoutDashboard,
  },
  directory: {
    label: "Staff Directory",
    description: "Profiles, departments & employment records",
    icon: Users,
  },
  documents: {
    label: "Documents",
    description: "Contracts, policies & private HR vault",
    icon: FileText,
  },
  announcements: {
    label: "Announcements",
    description: "Company notices & staff broadcasts",
    icon: Megaphone,
  },
  "finance-overview": {
    label: "Financial Overview",
    description: "Payroll obligations, liabilities & alerts",
    icon: LayoutDashboard,
  },
  compensation: {
    label: "Compensation",
    description: "Salary structures, pay grades & history",
    icon: Banknote,
  },
  payroll: {
    label: "Payroll",
    description: "Monthly runs, approvals, payments & payslips",
    icon: Calculator,
  },
  benefits: {
    label: "Benefits & Welfare",
    description: "Bonuses, welfare & reimbursement claims",
    icon: Gift,
  },
  loans: {
    label: "Loans & Advances",
    description: "Staff loans, balances & repayment tracking",
    icon: Wallet,
  },
  deductions: {
    label: "Deductions",
    description: "Recurring, one-time & statutory rule settings",
    icon: MinusCircle,
  },
  "finance-reports": {
    label: "HR Finance Reports",
    description: "Cost trends, liabilities & Finance reconciliation",
    icon: TrendingUp,
  },
  attendance: {
    label: "Attendance",
    description: "Daily check-ins & correction approvals",
    icon: Clock,
  },
  leave: {
    label: "Leave Management",
    description: "Leave requests, calendars & policies",
    icon: Calendar,
  },
  reports: {
    label: "HR Reports",
    description: "Workforce metrics & CSV exports",
    icon: BarChart3,
  },
  settings: {
    label: "HR Settings",
    description: "Workday hours, leave & governance rules",
    icon: Settings,
  },
};

const PORTAL_TAB_GROUPS: Array<{
  id: string;
  label: string;
  items: Array<{ key: HrPortalTab; label: string; icon: any }>;
}> = [
  {
    id: "self-profile",
    label: "Profile & Work",
    items: [
      { key: "profile", label: "My Profile", icon: UserCheck },
      { key: "responsibilities", label: "My Responsibilities", icon: CheckSquare },
      { key: "announcements", label: "Announcements", icon: Megaphone },
    ],
  },
  {
    id: "self-finance",
    label: "My Pay & Finance",
    items: [
      { key: "my-compensation", label: "My Pay & Payslips", icon: Banknote },
      { key: "my-benefits", label: "My Benefits & Claims", icon: Gift },
      { key: "my-loans", label: "My Loans & Deductions", icon: Wallet },
    ],
  },
  {
    id: "self-time",
    label: "Time & Documents",
    items: [
      { key: "attendance", label: "My Attendance", icon: Clock },
      { key: "leave", label: "My Leave", icon: Calendar },
      { key: "documents", label: "My Documents", icon: FileText },
    ],
  },
];

interface HrManagementNavProps {
  role: string | null | undefined;
  activeTab: HrManagementTab;
  onSelectTab: (tab: HrManagementTab) => void;
  badges?: HrNavBadges;
}

/**
 * Enterprise 5-Category HR Workspace Navigation (Zero Horizontal Scroll).
 * Displays the 5 primary logical categories cleanly in a responsive grid,
 * with contextual sub-navigation pills revealed for the active category.
 */
export function HrManagementNav({
  role,
  activeTab,
  onSelectTab,
  badges = {},
}: HrManagementNavProps) {
  const categories = getAuthorizedHrCategories(role);
  const activeCategoryId = getHrCategoryForTab(activeTab);
  const activeCategory =
    categories.find((c) => c.id === activeCategoryId) || categories[0];

  const getCategoryBadgeCount = (catId: HrNavigationCategoryId): number => {
    if (catId === "time") {
      return (badges.leave || 0) + (badges.attendance || 0);
    }
    if (catId === "finance") {
      return (
        badges.finance ||
        (badges.payroll || 0) + (badges.benefits || 0) + (badges.loans || 0)
      );
    }
    return 0;
  };

  const getTabBadgeCount = (tab: HrManagementTab): number => {
    if (tab === "leave") return badges.leave || 0;
    if (tab === "attendance") return badges.attendance || 0;
    if (tab === "payroll") return badges.payroll || 0;
    if (tab === "benefits") return badges.benefits || 0;
    if (tab === "loans") return badges.loans || 0;
    return 0;
  };

  // Adaptive grid columns so 1, 2, 3, 4, or 5 authorized categories fill cleanly without horizontal scroll
  const gridColsClass =
    categories.length >= 5
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
      : categories.length === 4
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      : categories.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : categories.length === 2
      ? "grid-cols-1 sm:grid-cols-2"
      : "grid-cols-1";

  const activeTabMeta = MANAGEMENT_TAB_CONFIG[activeTab];

  return (
    <nav
      aria-label="HR Workspace Primary Navigation"
      className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden"
    >
      {/* Tier 1: Five Logical Enterprise Categories */}
      <div
        className={`grid gap-2 p-2.5 bg-slate-50/70 border-b border-slate-200/80 ${gridColsClass}`}
        role="tablist"
        aria-label="HR Workspace Categories"
      >
        {categories.map((cat) => {
          const Icon = CATEGORY_ICON[cat.id];
          const isSelected = activeCategory?.id === cat.id;
          const catBadge = getCategoryBadgeCount(cat.id);
          const defaultTab = cat.allowedTabs[0];

          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-hr-category={cat.id}
              onClick={() => {
                if (!isSelected && defaultTab) {
                  onSelectTab(defaultTab);
                } else if (isSelected && cat.allowedTabs.length === 1 && defaultTab) {
                  onSelectTab(defaultTab);
                }
              }}
              className={`group flex items-start gap-3 rounded-xl px-3.5 py-2.5 text-left transition border cursor-pointer ${
                isSelected
                  ? "bg-[#0A2558] text-white border-[#0A2558] shadow-xs"
                  : "bg-white text-slate-700 border-slate-200/80 hover:border-[#0A2558]/40 hover:bg-blue-50/40"
              }`}
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                  isSelected
                    ? "bg-white/15 text-amber-300"
                    : "bg-slate-100 text-slate-500 group-hover:bg-blue-100/70 group-hover:text-[#0A2558]"
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-extrabold tracking-tight truncate">
                    {cat.label}
                  </span>
                  {catBadge > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                        isSelected
                          ? "bg-amber-400 text-slate-950"
                          : "bg-amber-100 text-amber-900 border border-amber-200"
                      }`}
                    >
                      {catBadge}
                    </span>
                  )}
                </div>
                <p
                  className={`mt-0.5 text-[11px] leading-snug line-clamp-1 ${
                    isSelected ? "text-blue-100/85" : "text-slate-500"
                  }`}
                >
                  {cat.allowedTabs.length > 1
                    ? `${cat.allowedTabs.length} modules • ${cat.description}`
                    : cat.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Tier 2: Contextual Sub-Navigation + Active Breadcrumb */}
      {activeCategory && (
        <div className="flex flex-col gap-2.5 px-3.5 py-3 bg-white sm:flex-row sm:items-center sm:justify-between">
          {activeCategory.allowedTabs.length > 1 ? (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="tablist"
              aria-label={`${activeCategory.label} Sub-sections`}
            >
              {activeCategory.allowedTabs.map((tabKey) => {
                const meta = MANAGEMENT_TAB_CONFIG[tabKey];
                const Icon = meta.icon;
                const isActive = activeTab === tabKey;
                const tabBadge = getTabBadgeCount(tabKey);

                return (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-hr-tab={tabKey}
                    onClick={() => onSelectTab(tabKey)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition border cursor-pointer ${
                      isActive
                        ? "bg-blue-50 text-[#0A2558] border-[#0A2558]/30 shadow-2xs"
                        : "bg-white text-slate-600 border-transparent hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        isActive ? "text-[#0A2558]" : "text-slate-400"
                      }`}
                    />
                    <span>{meta.label}</span>
                    {tabBadge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                          isActive
                            ? "bg-[#0A2558] text-amber-300"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {tabBadge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span className="font-bold text-[#0A2558]">{activeCategory.label}</span>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-slate-500">{activeTabMeta?.description}</span>
            </div>
          )}

          {/* Contextual breadcrumb pill on wider screens */}
          {activeCategory.allowedTabs.length > 1 && activeTabMeta && (
            <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0 pl-2 border-l border-slate-200">
              <span className="font-semibold text-slate-700">{activeCategory.shortLabel}</span>
              <ChevronRight className="h-3 w-3 text-slate-400" />
              <span className="font-bold text-[#0A2558]">{activeTabMeta.label}</span>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

interface HrPortalNavProps {
  activeTab: HrPortalTab;
  onSelectTab: (tab: HrPortalTab) => void;
  badges?: HrNavBadges;
}

/**
 * Clean, zero-horizontal-scroll Employee Self-Service Navigation grouped into 3 clear zones.
 */
export function HrPortalNav({
  activeTab,
  onSelectTab,
  badges = {},
}: HrPortalNavProps) {
  return (
    <nav
      aria-label="My Staff Portal Navigation"
      className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {PORTAL_TAB_GROUPS.map((group) => (
          <div
            key={group.id}
            className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
          >
            <p className="mb-2 px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={group.label}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                const badgeCount =
                  item.key === "responsibilities"
                    ? badges.responsibilities || 0
                    : item.key === "announcements"
                    ? badges.announcements || 0
                    : 0;

                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-portal-tab={item.key}
                    onClick={() => onSelectTab(item.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                      active
                        ? "bg-[#0A2558] text-white shadow-2xs"
                        : "bg-white text-slate-600 border border-slate-200/80 hover:border-[#0A2558]/40 hover:text-slate-900"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        active ? "text-amber-400" : "text-slate-400"
                      }`}
                    />
                    <span>{item.label}</span>
                    {badgeCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                          active
                            ? "bg-amber-400 text-slate-950"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </nav>
  );
}
