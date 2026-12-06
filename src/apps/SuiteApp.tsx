import { Helmet } from "react-helmet-async";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";
import { ThemeProvider } from "../auth/ThemeContext";
import { ProtectedRoute } from "../auth/ProtectedRoute";
import { BusinessProfileProvider } from "../lib/businessProfileContext";
import { AdminPortalLayout } from "../components/AdminPortalLayout";
import { AdminLoginPage } from "../pages/admin/Login";
import { AdminResetPasswordPage } from "../pages/admin/ResetPassword";
import { AdminChangePasswordPage } from "../pages/admin/ChangePassword";
import { AdminDashboard } from "../pages/admin/Dashboard";
import { AdminReferrals } from "../pages/admin/Referrals";
import { AdminClients } from "../pages/admin/Clients";
import { AdminReports } from "../pages/admin/Reports";
import { AdminSettings } from "../pages/admin/Settings";
import { ServicesCatalogPage } from "../pages/admin/ServicesCatalog";
import { ServiceRequestsPage } from "../pages/admin/ServiceRequests";
import { CacOperationsPage } from "../pages/admin/CacOperations";
import { TasksPage } from "../pages/admin/Tasks";
import { WorkflowsPage } from "../pages/admin/Workflows";
import { SlaSettingsPage } from "../pages/admin/SlaSettings";
import { DocumentsPage } from "../pages/admin/Documents";
import { BusinessesPage } from "../pages/admin/Businesses";
import { LeadsPipelinePage } from "../pages/admin/Leads";
import { FollowUpsPage } from "../pages/admin/FollowUps";
import { QuotationsPage } from "../pages/admin/Quotations";
import { InvoicesPage } from "../pages/admin/Invoices";
import { PaymentsPage } from "../pages/admin/Payments";
import { ExpensesPage } from "../pages/admin/Expenses";
import { VendorsPage } from "../pages/admin/Vendors";
import { AuditLogsPage } from "../pages/admin/AuditLogs";
import { AiSecretaryPage } from "../pages/admin/AiSecretary";
import { NotificationsPage } from "../pages/admin/Notifications";
import { ClientCommunicationsPage } from "../pages/admin/Communications";
import { StaffRbacPage } from "../pages/admin/Team";
import { HrWorkspacePage } from "../pages/admin/HrWorkspace";
import { Campaigns as AdminCampaigns } from "../pages/admin/Campaigns";
import { ServiceProfitabilityPage } from "../pages/admin/ServiceProfitability";
import { CashFlowForecastPage } from "../pages/admin/CashFlowForecast";
import { ComplianceCalendarPage } from "../pages/admin/ComplianceCalendar";
import { AppointmentsPage } from "../pages/admin/Appointments";
import { ServiceQualityPage } from "../pages/admin/ServiceQuality";
import { StaffPerformancePage } from "../pages/admin/StaffPerformance";
import { KnowledgeBasePage } from "../pages/admin/KnowledgeBase";
import { ApprovalsPage } from "../pages/admin/Approvals";
import { ExecutiveDashboardPage } from "../pages/admin/ExecutiveDashboard";
import { BackupRecoveryPage } from "../pages/admin/BackupRecovery";
import { MarketingAttributionPage } from "../pages/admin/MarketingAttribution";
import { ReceiptProfitabilityPage } from "../pages/admin/ReceiptProfitability";
import { ExpenseAllocationReportPage } from "../pages/admin/ExpenseAllocationReport";

/**
 * Isolated internal ABLEBIZ Suite application.
 * Works identically both when mounted under `/admin/*` in transitional combined mode
 * and when deployed independently to `suite.ablebiz.com.ng`.
 */
export function SuiteApp({ standalone = false }: { standalone?: boolean }) {
  const adminRoutes = (
    <>
      <Route path="login" element={<AdminLoginPage />} />
      <Route path="reset-password" element={<AdminResetPasswordPage />} />
      <Route
        path="change-password"
        element={
          <ProtectedRoute>
            <AdminChangePasswordPage />
          </ProtectedRoute>
        }
      />
      <Route
        element={
          <ProtectedRoute>
            <AdminPortalLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="dashboard" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
        <Route path="workbench" element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="leads" element={<ProtectedRoute requiredModule="crm"><LeadsPipelinePage /></ProtectedRoute>} />
        <Route path="clients" element={<ProtectedRoute requiredModule="crm"><AdminClients /></ProtectedRoute>} />
        <Route path="businesses" element={<ProtectedRoute requiredModule="crm"><BusinessesPage /></ProtectedRoute>} />
        <Route path="follow-ups" element={<ProtectedRoute requiredModule="crm"><FollowUpsPage /></ProtectedRoute>} />
        <Route path="services-catalog" element={<ProtectedRoute requiredModule="operations"><ServicesCatalogPage /></ProtectedRoute>} />
        <Route path="service-requests" element={<ProtectedRoute requiredModule="operations"><ServiceRequestsPage /></ProtectedRoute>} />
        <Route path="cac-operations" element={<ProtectedRoute requiredModule="operations"><CacOperationsPage /></ProtectedRoute>} />
        <Route path="cac" element={<Navigate to="/admin/cac-operations" replace />} />
        <Route path="tasks" element={<ProtectedRoute requiredModule="operations"><TasksPage /></ProtectedRoute>} />
        <Route path="sla-settings" element={<ProtectedRoute requiredModule="operations"><SlaSettingsPage /></ProtectedRoute>} />
        <Route path="workflows" element={<ProtectedRoute requiredModule="operations"><WorkflowsPage /></ProtectedRoute>} />
        <Route path="documents" element={<ProtectedRoute requiredModule="operations"><DocumentsPage /></ProtectedRoute>} />
        <Route path="knowledge-base" element={<ProtectedRoute><KnowledgeBasePage /></ProtectedRoute>} />
        <Route path="sops" element={<Navigate to="/admin/knowledge-base?tab=sops" replace />} />
        <Route path="approvals" element={<ProtectedRoute><ApprovalsPage /></ProtectedRoute>} />
        <Route path="approval-rules" element={<Navigate to="/admin/approvals?tab=rules" replace />} />
        <Route path="quotations" element={<ProtectedRoute requiredModule="finance"><QuotationsPage /></ProtectedRoute>} />
        <Route path="invoices" element={<ProtectedRoute requiredModule="finance"><InvoicesPage /></ProtectedRoute>} />
        <Route path="payments" element={<ProtectedRoute requiredModule="finance"><PaymentsPage /></ProtectedRoute>} />
        <Route path="expenses" element={<ProtectedRoute requiredModule="finance"><ExpensesPage /></ProtectedRoute>} />
        <Route path="vendors" element={<ProtectedRoute requiredModule="finance"><VendorsPage /></ProtectedRoute>} />
        <Route path="cash-flow-forecast" element={<ProtectedRoute requiredModule="finance"><CashFlowForecastPage /></ProtectedRoute>} />
        <Route path="finance/cash-flow-forecast" element={<ProtectedRoute requiredModule="finance"><CashFlowForecastPage /></ProtectedRoute>} />
        <Route path="finance/receipt-profitability" element={<ProtectedRoute requiredModule="finance"><ReceiptProfitabilityPage /></ProtectedRoute>} />
        <Route path="receipt-profitability" element={<Navigate to="/admin/finance/receipt-profitability" replace />} />
        <Route path="finance/expense-allocations" element={<ProtectedRoute requiredModule="finance"><ExpenseAllocationReportPage /></ProtectedRoute>} />
        <Route path="expense-allocations" element={<Navigate to="/admin/finance/expense-allocations" replace />} />
        <Route path="compliance-calendar" element={<ProtectedRoute><ComplianceCalendarPage /></ProtectedRoute>} />
        <Route path="compliance" element={<Navigate to="/admin/compliance-calendar" replace />} />
        <Route path="appointments" element={<ProtectedRoute><AppointmentsPage /></ProtectedRoute>} />
        <Route path="service-quality" element={<ProtectedRoute><ServiceQualityPage /></ProtectedRoute>} />
        <Route path="audit-logs" element={<ProtectedRoute requiredRole={["super_admin", "admin"]}><AuditLogsPage /></ProtectedRoute>} />
        <Route path="audit" element={<Navigate to="/admin/audit-logs" replace />} />
        <Route path="ai-secretary" element={<ProtectedRoute><AiSecretaryPage /></ProtectedRoute>} />
        <Route path="notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
        <Route path="backup-recovery" element={<ProtectedRoute requiredRole={["super_admin", "admin"]}><BackupRecoveryPage /></ProtectedRoute>} />
        <Route path="business-continuity" element={<Navigate to="/admin/backup-recovery" replace />} />
        <Route path="communications" element={<ProtectedRoute><ClientCommunicationsPage /></ProtectedRoute>} />
        <Route path="communication-templates" element={<ProtectedRoute><ClientCommunicationsPage /></ProtectedRoute>} />
        <Route path="hr/:section?" element={<ProtectedRoute requiredModule="hr"><HrWorkspacePage /></ProtectedRoute>} />
        <Route path="my-portal" element={<ProtectedRoute requiredModule="hr"><Navigate to="/admin/hr/portal" replace /></ProtectedRoute>} />
        <Route path="team" element={<ProtectedRoute requiredRole={["super_admin", "admin"]}><StaffRbacPage /></ProtectedRoute>} />
        <Route path="team/staff-performance" element={<ProtectedRoute requiredRole={["super_admin", "admin", "operations_manager"]}><StaffPerformancePage /></ProtectedRoute>} />
        <Route path="campaigns" element={<ProtectedRoute><AdminCampaigns /></ProtectedRoute>} />
        <Route path="referrals" element={<ProtectedRoute><AdminReferrals /></ProtectedRoute>} />
        <Route path="executive-dashboard" element={<ProtectedRoute requiredRole={["super_admin", "admin", "operations_manager"]}><ExecutiveDashboardPage /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute requiredModule="reports"><AdminReports /></ProtectedRoute>} />
        <Route path="reports/marketing-attribution" element={<ProtectedRoute><MarketingAttributionPage /></ProtectedRoute>} />
        <Route path="marketing-attribution" element={<Navigate to="/admin/reports/marketing-attribution" replace />} />
        <Route path="reports/service-profitability" element={<ProtectedRoute requiredModule="reports"><ServiceProfitabilityPage /></ProtectedRoute>} />
        <Route path="service-profitability" element={<ProtectedRoute requiredModule="reports"><ServiceProfitabilityPage /></ProtectedRoute>} />
        <Route path="reports/staff-performance" element={<ProtectedRoute requiredModule="reports"><StaffPerformancePage /></ProtectedRoute>} />
        <Route path="staff-performance" element={<Navigate to="/admin/reports/staff-performance" replace />} />
        <Route path="settings" element={<ProtectedRoute><AdminSettings /></ProtectedRoute>} />
      </Route>
      {/* Unknown /admin/* routes pass through ProtectedRoute (unauthenticated -> /admin/login; staff -> /admin/dashboard) */}
      <Route
        path="*"
        element={
          <ProtectedRoute>
            <Navigate to="/admin/dashboard" replace />
          </ProtectedRoute>
        }
      />
    </>
  );

  return (
    <AuthProvider>
      <BusinessProfileProvider>
        <ThemeProvider>
          <Helmet>
            <title>ABLEBIZ Suite — Internal Operations Portal</title>
            <meta name="robots" content="noindex, nofollow, noarchive" />
          </Helmet>
          {standalone ? (
            <Routes>
              <Route path="/" element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="/admin">{adminRoutes}</Route>
              <Route path="/admin-porter/*" element={<Navigate to="/admin" replace />} />
              <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
            </Routes>
          ) : (
            <Routes>{adminRoutes}</Routes>
          )}
        </ThemeProvider>
      </BusinessProfileProvider>
    </AuthProvider>
  );
}

export default SuiteApp;
