-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-03 REMEDIATION MIGRATION
-- Database-Level RBAC & RLS Hardening Across Financial, CRM, Operations,
-- Scheduling, Quality, RBAC Configuration, and Audit Tables
-- Target: Staging Supabase project (lrbegezsemnxzovjpykg) ONLY during Phase 2A
-- ==============================================================================
-- Authoritative Canonical Role Alignment (8 roles):
--   super_admin, admin, operations_manager, registration_officer,
--   accounts_officer, client_service_officer, marketing_officer, viewer
--
-- Key Vulnerabilities Remediated:
--   1. Removes blanket "Active staff full access on <table>" (ALL) policies on
--      15 core tables that previously allowed viewer, registration_officer,
--      client_service_officer, and marketing_officer to read/modify/delete
--      financial ledgers, client records, and RBAC rules directly via PostgREST.
--   2. Closes CRITICAL privilege-escalation vector on public.roles_permissions
--      (now SELECT for active staff; INSERT/UPDATE/DELETE strictly super_admin).
--   3. Removes permissive-policy bypass on service_requests & cac_applications
--      where blanket ALL policies overrode narrower role-scoped policies.
--   4. Revokes direct table privileges from anon across internal tables while
--      preserving SECURITY DEFINER public RPC execution.
--   5. Preserves and reinforces immutability on audit_logs and
--      expense_allocation_audit_logs.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. DEFENSE-IN-DEPTH: REVOKE DIRECT ANON TABLE GRANTS ON INTERNAL TABLES
-- ==============================================================================
revoke all on table
  public.clients,
  public.businesses,
  public.leads,
  public.follow_ups,
  public.service_requests,
  public.cac_applications,
  public.tasks,
  public.documents,
  public.quotations,
  public.quotation_items,
  public.invoices,
  public.invoice_items,
  public.payments,
  public.expenses,
  public.expense_receipt_allocations,
  public.expense_allocation_audit_logs,
  public.vendors,
  public.financial_budgets,
  public.projected_expenses,
  public.appointments,
  public.client_feedback,
  public.roles_permissions,
  public.audit_logs
from anon;

-- Reinforce audit-log immutability at privilege layer
revoke update, delete, truncate on table public.audit_logs from authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.expense_allocation_audit_logs from authenticated;

-- Ensure RLS is explicitly enabled on all 23 tables
alter table public.clients enable row level security;
alter table public.businesses enable row level security;
alter table public.leads enable row level security;
alter table public.follow_ups enable row level security;
alter table public.service_requests enable row level security;
alter table public.cac_applications enable row level security;
alter table public.tasks enable row level security;
alter table public.documents enable row level security;
alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_receipt_allocations enable row level security;
alter table public.expense_allocation_audit_logs enable row level security;
alter table public.vendors enable row level security;
alter table public.financial_budgets enable row level security;
alter table public.projected_expenses enable row level security;
alter table public.appointments enable row level security;
alter table public.client_feedback enable row level security;
alter table public.roles_permissions enable row level security;
alter table public.audit_logs enable row level security;

-- ==============================================================================
-- 2. FINANCIAL LEDGERS & TREASURY TABLES
--    SELECT: super_admin, admin, accounts_officer, operations_manager, viewer
--    INSERT/UPDATE: super_admin, admin, accounts_officer
--    DELETE: super_admin (invoice_items also allows admin/accounts_officer)
-- ==============================================================================

-- 2a. invoices
drop policy if exists "Active staff full access on invoices" on public.invoices;
drop policy if exists "invoices_select_finance_viewers" on public.invoices;
drop policy if exists "invoices_insert_finance_writers" on public.invoices;
drop policy if exists "invoices_update_finance_writers" on public.invoices;
drop policy if exists "invoices_delete_super_admin" on public.invoices;

create policy "invoices_select_finance_viewers" on public.invoices
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "invoices_insert_finance_writers" on public.invoices
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "invoices_update_finance_writers" on public.invoices
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "invoices_delete_super_admin" on public.invoices
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2b. invoice_items
drop policy if exists "Active staff full access on invoice_items" on public.invoice_items;
drop policy if exists "invoice_items_select_finance_viewers" on public.invoice_items;
drop policy if exists "invoice_items_insert_finance_writers" on public.invoice_items;
drop policy if exists "invoice_items_update_finance_writers" on public.invoice_items;
drop policy if exists "invoice_items_delete_finance_writers" on public.invoice_items;

create policy "invoice_items_select_finance_viewers" on public.invoice_items
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "invoice_items_insert_finance_writers" on public.invoice_items
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "invoice_items_update_finance_writers" on public.invoice_items
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "invoice_items_delete_finance_writers" on public.invoice_items
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

-- 2c. payments
drop policy if exists "Active staff full access on payments" on public.payments;
drop policy if exists "payments_select_finance_viewers" on public.payments;
drop policy if exists "payments_insert_finance_writers" on public.payments;
drop policy if exists "payments_update_finance_writers" on public.payments;
drop policy if exists "payments_delete_super_admin" on public.payments;

create policy "payments_select_finance_viewers" on public.payments
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "payments_insert_finance_writers" on public.payments
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "payments_update_finance_writers" on public.payments
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "payments_delete_super_admin" on public.payments
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2d. expenses
drop policy if exists "Active staff full access on expenses" on public.expenses;
drop policy if exists "expenses_select_finance_viewers" on public.expenses;
drop policy if exists "expenses_insert_finance_writers" on public.expenses;
drop policy if exists "expenses_update_finance_writers" on public.expenses;
drop policy if exists "expenses_delete_super_admin" on public.expenses;

create policy "expenses_select_finance_viewers" on public.expenses
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "expenses_insert_finance_writers" on public.expenses
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "expenses_update_finance_writers" on public.expenses
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "expenses_delete_super_admin" on public.expenses
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2e. vendors
drop policy if exists "Active staff full access on vendors" on public.vendors;
drop policy if exists "vendors_select_finance_viewers" on public.vendors;
drop policy if exists "vendors_insert_finance_writers" on public.vendors;
drop policy if exists "vendors_update_finance_writers" on public.vendors;
drop policy if exists "vendors_delete_super_admin" on public.vendors;

create policy "vendors_select_finance_viewers" on public.vendors
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "vendors_insert_finance_writers" on public.vendors
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "vendors_update_finance_writers" on public.vendors
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "vendors_delete_super_admin" on public.vendors
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2f. financial_budgets
drop policy if exists "Authorized finance officers can manage financial budgets" on public.financial_budgets;
drop policy if exists "financial_budgets_select_authorized" on public.financial_budgets;
drop policy if exists "financial_budgets_select_finance_viewers" on public.financial_budgets;
drop policy if exists "financial_budgets_insert_finance_writers" on public.financial_budgets;
drop policy if exists "financial_budgets_update_finance_writers" on public.financial_budgets;
drop policy if exists "financial_budgets_delete_super_admin" on public.financial_budgets;

create policy "financial_budgets_select_finance_viewers" on public.financial_budgets
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "financial_budgets_insert_finance_writers" on public.financial_budgets
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "financial_budgets_update_finance_writers" on public.financial_budgets
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "financial_budgets_delete_super_admin" on public.financial_budgets
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2g. projected_expenses
drop policy if exists "Authorized finance officers can manage projected expenses" on public.projected_expenses;
drop policy if exists "projected_expenses_select_authorized" on public.projected_expenses;
drop policy if exists "projected_expenses_select_finance_viewers" on public.projected_expenses;
drop policy if exists "projected_expenses_insert_finance_writers" on public.projected_expenses;
drop policy if exists "projected_expenses_update_finance_writers" on public.projected_expenses;
drop policy if exists "projected_expenses_delete_super_admin" on public.projected_expenses;

create policy "projected_expenses_select_finance_viewers" on public.projected_expenses
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "projected_expenses_insert_finance_writers" on public.projected_expenses
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "projected_expenses_update_finance_writers" on public.projected_expenses
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "projected_expenses_delete_super_admin" on public.projected_expenses
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 2h. expense_receipt_allocations (scoped TO authenticated; preserves strict finance writes)
drop policy if exists "Authorized staff can view expense allocations" on public.expense_receipt_allocations;
drop policy if exists "Accounts and Admin can insert expense allocations" on public.expense_receipt_allocations;
drop policy if exists "Accounts and Admin can update expense allocations" on public.expense_receipt_allocations;
drop policy if exists "Accounts and Admin can delete expense allocations" on public.expense_receipt_allocations;

create policy "Authorized staff can view expense allocations" on public.expense_receipt_allocations
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "Accounts and Admin can insert expense allocations" on public.expense_receipt_allocations
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "Accounts and Admin can update expense allocations" on public.expense_receipt_allocations
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "Accounts and Admin can delete expense allocations" on public.expense_receipt_allocations
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

-- 2i. expense_allocation_audit_logs (strictly read-only for super_admin, admin, accounts_officer)
drop policy if exists "Authorized staff can view allocation audit logs" on public.expense_allocation_audit_logs;

create policy "Authorized staff can view allocation audit logs" on public.expense_allocation_audit_logs
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

-- ==============================================================================
-- 3. COMMERCIAL QUOTATIONS (quotations, quotation_items)
-- ==============================================================================
drop policy if exists "Active staff full access on quotations" on public.quotations;
drop policy if exists "quotations_select_authorized" on public.quotations;
drop policy if exists "quotations_insert_authorized" on public.quotations;
drop policy if exists "quotations_update_authorized" on public.quotations;
drop policy if exists "quotations_delete_super_admin" on public.quotations;

create policy "quotations_select_authorized" on public.quotations
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "quotations_insert_authorized" on public.quotations
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "quotations_update_authorized" on public.quotations
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "quotations_delete_super_admin" on public.quotations
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

drop policy if exists "Active staff full access on quotation_items" on public.quotation_items;
drop policy if exists "quotation_items_select_authorized" on public.quotation_items;
drop policy if exists "quotation_items_insert_authorized" on public.quotation_items;
drop policy if exists "quotation_items_update_authorized" on public.quotation_items;
drop policy if exists "quotation_items_delete_authorized" on public.quotation_items;

create policy "quotation_items_select_authorized" on public.quotation_items
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "quotation_items_insert_authorized" on public.quotation_items
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "quotation_items_update_authorized" on public.quotation_items
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "quotation_items_delete_authorized" on public.quotation_items
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'operations_manager'::public.staff_role
    ])
  );

-- ==============================================================================
-- 4. CRM CORE (clients, businesses, leads, follow_ups)
-- ==============================================================================

-- 4a. clients
-- SELECT: all active staff (required for operational/CAC/invoice/quotation FK lookups)
-- INSERT/UPDATE: CRM writers only (blocks registration_officer, accounts_officer, viewer)
-- DELETE: super_admin only
drop policy if exists "Active staff full access on clients" on public.clients;
drop policy if exists "clients_select_active_staff" on public.clients;
drop policy if exists "clients_insert_crm_writers" on public.clients;
drop policy if exists "clients_update_crm_writers" on public.clients;
drop policy if exists "clients_delete_super_admin" on public.clients;

create policy "clients_select_active_staff" on public.clients
  for select to authenticated
  using (public.is_active_staff());

create policy "clients_insert_crm_writers" on public.clients
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "clients_update_crm_writers" on public.clients
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "clients_delete_super_admin" on public.clients
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 4b. businesses
drop policy if exists "Active staff full access on businesses" on public.businesses;
drop policy if exists "businesses_select_active_staff" on public.businesses;
drop policy if exists "businesses_insert_authorized" on public.businesses;
drop policy if exists "businesses_update_authorized" on public.businesses;
drop policy if exists "businesses_delete_super_admin" on public.businesses;

create policy "businesses_select_active_staff" on public.businesses
  for select to authenticated
  using (public.is_active_staff());

create policy "businesses_insert_authorized" on public.businesses
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "businesses_update_authorized" on public.businesses
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "businesses_delete_super_admin" on public.businesses
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 4c. leads
drop policy if exists "leads_select_active_staff" on public.leads;
drop policy if exists "leads_select_crm_viewers" on public.leads;
drop policy if exists "leads_insert_crm_staff" on public.leads;
drop policy if exists "leads_update_crm_staff" on public.leads;
drop policy if exists "leads_delete_super_admin" on public.leads;

create policy "leads_select_crm_viewers" on public.leads
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "leads_insert_crm_staff" on public.leads
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "leads_update_crm_staff" on public.leads
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'marketing_officer'::public.staff_role
    ])
  );

create policy "leads_delete_super_admin" on public.leads
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 4d. follow_ups
drop policy if exists "Active staff full access on follow_ups" on public.follow_ups;
drop policy if exists "follow_ups_select_active_staff" on public.follow_ups;
drop policy if exists "follow_ups_insert_non_viewer_staff" on public.follow_ups;
drop policy if exists "follow_ups_update_non_viewer_staff" on public.follow_ups;
drop policy if exists "follow_ups_delete_management" on public.follow_ups;

create policy "follow_ups_select_active_staff" on public.follow_ups
  for select to authenticated
  using (public.is_active_staff());

create policy "follow_ups_insert_non_viewer_staff" on public.follow_ups
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  );

create policy "follow_ups_update_non_viewer_staff" on public.follow_ups
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  );

create policy "follow_ups_delete_management" on public.follow_ups
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role
    ])
  );

-- ==============================================================================
-- 5. OPERATIONS CORE (service_requests, cac_applications, tasks, documents)
-- ==============================================================================

-- 5a. service_requests (DROP blanket ALL policy that previously bypassed role checks!)
drop policy if exists "Active staff full access on service_requests" on public.service_requests;
drop policy if exists "Active staff can view service requests" on public.service_requests;
drop policy if exists "Authorized staff can insert service requests" on public.service_requests;
drop policy if exists "Authorized staff can update service requests" on public.service_requests;
drop policy if exists "service_requests_select_authorized" on public.service_requests;
drop policy if exists "service_requests_insert_authorized" on public.service_requests;
drop policy if exists "service_requests_update_authorized" on public.service_requests;
drop policy if exists "service_requests_delete_super_admin" on public.service_requests;

create policy "service_requests_select_authorized" on public.service_requests
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "service_requests_insert_authorized" on public.service_requests
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "service_requests_update_authorized" on public.service_requests
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "service_requests_delete_super_admin" on public.service_requests
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 5b. cac_applications (DROP blanket ALL policy that previously bypassed role checks!)
drop policy if exists "Active staff full access on cac_applications" on public.cac_applications;
drop policy if exists "Active staff can view cac applications" on public.cac_applications;
drop policy if exists "Authorized staff can insert cac applications" on public.cac_applications;
drop policy if exists "Authorized staff can update cac applications" on public.cac_applications;
drop policy if exists "cac_applications_select_authorized" on public.cac_applications;
drop policy if exists "cac_applications_insert_authorized" on public.cac_applications;
drop policy if exists "cac_applications_update_authorized" on public.cac_applications;
drop policy if exists "cac_applications_delete_super_admin" on public.cac_applications;

create policy "cac_applications_select_authorized" on public.cac_applications
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "cac_applications_insert_authorized" on public.cac_applications
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role
    ])
  );

create policy "cac_applications_update_authorized" on public.cac_applications
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role
    ])
  );

create policy "cac_applications_delete_super_admin" on public.cac_applications
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- 5c. tasks
drop policy if exists "Active staff full access on tasks" on public.tasks;
drop policy if exists "tasks_select_active_staff" on public.tasks;
drop policy if exists "tasks_insert_non_viewer_staff" on public.tasks;
drop policy if exists "tasks_update_non_viewer_staff" on public.tasks;
drop policy if exists "tasks_delete_management" on public.tasks;

create policy "tasks_select_active_staff" on public.tasks
  for select to authenticated
  using (public.is_active_staff());

create policy "tasks_insert_non_viewer_staff" on public.tasks
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  );

create policy "tasks_update_non_viewer_staff" on public.tasks
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() <> 'viewer'::public.staff_role
  );

create policy "tasks_delete_management" on public.tasks
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role
    ])
  );

-- 5d. documents
drop policy if exists "Active staff full access on documents" on public.documents;
drop policy if exists "documents_select_authorized" on public.documents;
drop policy if exists "documents_insert_authorized" on public.documents;
drop policy if exists "documents_update_authorized" on public.documents;
drop policy if exists "documents_delete_management" on public.documents;

create policy "documents_select_authorized" on public.documents
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role,
      'viewer'::public.staff_role
    ])
  );

create policy "documents_insert_authorized" on public.documents
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "documents_update_authorized" on public.documents
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "documents_delete_management" on public.documents
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role
    ])
  );

-- ==============================================================================
-- 6. SCHEDULING & QUALITY (appointments, client_feedback)
-- ==============================================================================
drop policy if exists "appointments_manage_authorized_staff" on public.appointments;
drop policy if exists "appointments_insert_authorized_staff" on public.appointments;
drop policy if exists "appointments_update_authorized_staff" on public.appointments;
drop policy if exists "appointments_delete_management" on public.appointments;

create policy "appointments_insert_authorized_staff" on public.appointments
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "appointments_update_authorized_staff" on public.appointments
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role,
      'registration_officer'::public.staff_role,
      'client_service_officer'::public.staff_role,
      'accounts_officer'::public.staff_role
    ])
  );

create policy "appointments_delete_management" on public.appointments
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'operations_manager'::public.staff_role
    ])
  );

drop policy if exists "client_feedback_delete_super_admin" on public.client_feedback;
create policy "client_feedback_delete_super_admin" on public.client_feedback
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- ==============================================================================
-- 7. CRITICAL RBAC CONFIGURATION (roles_permissions) & AUDIT LOGS (audit_logs)
-- ==============================================================================
drop policy if exists "Active staff full access on roles_permissions" on public.roles_permissions;
drop policy if exists "roles_permissions_select_active_staff" on public.roles_permissions;
drop policy if exists "roles_permissions_insert_super_admin" on public.roles_permissions;
drop policy if exists "roles_permissions_update_super_admin" on public.roles_permissions;
drop policy if exists "roles_permissions_delete_super_admin" on public.roles_permissions;

create policy "roles_permissions_select_active_staff" on public.roles_permissions
  for select to authenticated
  using (public.is_active_staff());

create policy "roles_permissions_insert_super_admin" on public.roles_permissions
  for insert to authenticated
  with check (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

create policy "roles_permissions_update_super_admin" on public.roles_permissions
  for update to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

create policy "roles_permissions_delete_super_admin" on public.roles_permissions
  for delete to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- Re-verify audit_logs strict SELECT policy includes is_active_staff()
drop policy if exists "Management can view audit logs" on public.audit_logs;
create policy "Management can view audit logs" on public.audit_logs
  for select to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = any (array[
      'super_admin'::public.staff_role,
      'admin'::public.staff_role
    ])
  );

commit;
