-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-03 V2 REMEDIATION MIGRATION (REC-02 + REC-03)
-- Versioned, Dependency-Checked, Idempotent Database-Level RBAC & RLS Hardening
-- Covers 25 Tables: Financial, Commercial, CRM, Operations, Scheduling, Quality,
-- RBAC Configuration, Staff Profiles, Staff Change Requests, and Audit Tables.
--
-- Target: Isolated Staging Supabase (lrbegezsemnxzovjpykg) ONLY during Phase 2A.
-- DO NOT EXECUTE AGAINST PRODUCTION WITHOUT SEPARATE WRITTEN AUTHORIZATION.
-- ==============================================================================
-- Key Fixes over V1 (MIGRATION_STG03_DB_RBAC_RLS_HARDENING.sql):
--   1. Fail-fast preflight dependency verification (core tables, helpers, enum).
--   2. Explicitly drops "Active staff full access on leads" (preventing
--      permissive OR-bypass on Production & Staging public.leads).
--   3. Explicitly drops "Staff can update own password flag" on
--      public.staff_profiles (closes REC-03 row-wide self-promotion vector).
--   4. Hardens public.clear_own_password_change_flag() to enforce
--      is_active = true and auth_status <> 'not_provisioned'.
--   5. Revokes direct anon grants AND authenticated TRUNCATE privileges across
--      all targeted internal tables (RLS does not govern TRUNCATE in PostgreSQL).
--   6. Safeguards Phase 9-11 optional tables (appointments, client_feedback)
--      via to_regclass() existence checks while strictly enforcing all 23 core
--      tables, so no table-missing crash can occur if applied to a 62-table
--      baseline without Phase 9-11.
-- ==============================================================================

begin;

-- ==============================================================================
-- 0. PREFLIGHT DEPENDENCY CHECK (FAIL-CLOSED IF CORE OBJECTS ARE MISSING)
-- ==============================================================================
do $$
declare
  v_missing text[];
  v_tbl text;
  v_required_tables text[] := array[
    'clients','businesses','leads','follow_ups','service_requests','cac_applications',
    'tasks','documents','quotations','quotation_items','invoices','invoice_items',
    'payments','expenses','expense_receipt_allocations','expense_allocation_audit_logs',
    'vendors','financial_budgets','projected_expenses','roles_permissions',
    'audit_logs','staff_profiles','staff_change_requests'
  ];
begin
  if to_regprocedure('public.is_active_staff()') is null then
    raise exception 'PREFLIGHT_FAILED: Required helper function public.is_active_staff() is missing.';
  end if;
  if to_regprocedure('public.current_staff_role()') is null then
    raise exception 'PREFLIGHT_FAILED: Required helper function public.current_staff_role() is missing.';
  end if;
  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'staff_role'
  ) then
    raise exception 'PREFLIGHT_FAILED: Required enum public.staff_role is missing.';
  end if;

  foreach v_tbl in array v_required_tables loop
    if to_regclass('public.' || v_tbl) is null then
      v_missing := array_append(v_missing, v_tbl);
    end if;
  end loop;

  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'PREFLIGHT_FAILED: Required core tables missing: %', array_to_string(v_missing, ', ');
  end if;
end $$;

-- ==============================================================================
-- 1. DEFENSE-IN-DEPTH GRANTS & RLS ENABLEMENT (23 CORE TABLES + 2 OPTIONAL)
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
  public.roles_permissions,
  public.audit_logs,
  public.staff_profiles,
  public.staff_change_requests
from anon;

-- Revoke TRUNCATE from authenticated across all core internal tables
-- (PostgreSQL RLS does not govern TRUNCATE).
revoke truncate on table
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
  public.roles_permissions,
  public.audit_logs,
  public.staff_profiles,
  public.staff_change_requests
from authenticated;

-- Reinforce audit-log immutability at privilege layer
revoke update, delete, truncate on table public.audit_logs from authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.expense_allocation_audit_logs from authenticated;

-- Ensure super_admin lead deletion policy is executable at grant layer (strictly RLS-gated to super_admin)
grant delete on table public.leads to authenticated;

-- Ensure RLS is explicitly enabled on all 23 core tables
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
alter table public.roles_permissions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.staff_change_requests enable row level security;

-- ==============================================================================
-- 2. REC-03: STAFF PROFILES PRIVILEGE ESCALATION HARDENING & PASSWORD RPC
-- ==============================================================================
-- Explicitly remove legacy row-wide self-update policy if present
drop policy if exists "Staff can update own password flag" on public.staff_profiles;
drop policy if exists "Superadmin can manage staff profiles" on public.staff_profiles;
drop policy if exists "Staff can read all active profiles" on public.staff_profiles;

create policy "Staff can read all active profiles" on public.staff_profiles
  for select to authenticated
  using (public.is_active_staff());

create policy "Superadmin can manage staff profiles" on public.staff_profiles
  for all to authenticated
  using (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  )
  with check (
    public.is_active_staff()
    and public.current_staff_role() = 'super_admin'::public.staff_role
  );

-- Harden clear_own_password_change_flag() to require active, provisioned staff profile
create or replace function public.clear_own_password_change_flag()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_auth_uid uuid;
  v_staff_id uuid;
  v_staff_email text;
  v_staff_name text;
  v_is_active boolean;
  v_auth_status text;
begin
  v_caller_auth_uid := auth.uid();
  if v_caller_auth_uid is null then
    raise exception 'Unauthorized: Caller session is unauthenticated'
      using errcode = '42501';
  end if;

  select id, email, full_name, is_active, auth_status
  into v_staff_id, v_staff_email, v_staff_name, v_is_active, v_auth_status
  from public.staff_profiles
  where auth_uid = v_caller_auth_uid;

  if v_staff_id is null then
    raise exception 'Forbidden: No staff profile linked to active authenticated identity'
      using errcode = '42501';
  end if;

  if not coalesce(v_is_active, false) then
    raise exception 'Forbidden: Inactive staff account cannot clear password change flag'
      using errcode = '42501';
  end if;

  if coalesce(v_auth_status, '') = 'not_provisioned' then
    raise exception 'Forbidden: Unprovisioned staff account cannot clear password change flag'
      using errcode = '42501';
  end if;

  -- Narrow update: ONLY clears must_change_password and bumps updated_at
  update public.staff_profiles
  set must_change_password = false,
      updated_at = now()
  where id = v_staff_id;

  begin
    insert into public.audit_logs (
      staff_id,
      staff_email,
      action,
      entity_type,
      entity_id,
      old_values,
      new_values
    ) values (
      v_staff_id,
      v_staff_email,
      'staff_first_login_password_changed',
      'staff_profile',
      v_staff_id,
      jsonb_build_object('must_change_password', true),
      jsonb_build_object('must_change_password', false)
    );

    insert into public.activity_timeline (
      entity_type,
      entity_id,
      actor_type,
      actor_id,
      event_type,
      event_title,
      metadata
    ) values (
      'staff_profile',
      v_staff_id,
      'staff',
      v_staff_id,
      'password_changed',
      'First-login permanent password established for ' || coalesce(v_staff_name, v_staff_email),
      jsonb_build_object('status', 'completed')
    );
  exception when others then
    null;
  end;

  return jsonb_build_object(
    'success', true,
    'staff_id', v_staff_id,
    'must_change_password', false
  );
end;
$$;

revoke all on function public.clear_own_password_change_flag() from public, anon;
grant execute on function public.clear_own_password_change_flag() to authenticated;

-- ==============================================================================
-- 3. FINANCIAL LEDGERS & TREASURY TABLES
-- ==============================================================================
-- 3a. invoices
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

-- 3b. invoice_items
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

-- 3c. payments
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

-- 3d. expenses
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

-- 3e. vendors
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

-- 3f. financial_budgets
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

-- 3g. projected_expenses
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

-- 3h. expense_receipt_allocations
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

-- 3i. expense_allocation_audit_logs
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
-- 4. COMMERCIAL QUOTATIONS (quotations, quotation_items)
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
-- 5. CRM CORE (clients, businesses, leads, follow_ups)
-- ==============================================================================
-- 5a. clients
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

-- 5b. businesses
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

-- 5c. leads (EXPLICITLY drops legacy blanket "Active staff full access on leads"!)
drop policy if exists "Active staff full access on leads" on public.leads;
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

-- 5d. follow_ups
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
-- 6. OPERATIONS CORE (service_requests, cac_applications, tasks, documents)
-- ==============================================================================
-- 6a. service_requests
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

-- 6b. cac_applications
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

-- 6c. tasks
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

-- 6d. documents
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
-- 7. OPTIONAL PHASE 9-11 SCHEDULING & QUALITY (appointments, client_feedback)
--    Applied cleanly when tables exist (present on Staging; skipped safely if absent)
-- ==============================================================================
do $$
begin
  if to_regclass('public.appointments') is not null then
    execute 'revoke all on table public.appointments from anon';
    execute 'revoke truncate on table public.appointments from authenticated';
    execute 'alter table public.appointments enable row level security';

    execute 'drop policy if exists "appointments_manage_authorized_staff" on public.appointments';
    execute 'drop policy if exists "appointments_select_active_staff" on public.appointments';
    execute 'drop policy if exists "appointments_insert_authorized_staff" on public.appointments';
    execute 'drop policy if exists "appointments_update_authorized_staff" on public.appointments';
    execute 'drop policy if exists "appointments_delete_management" on public.appointments';

    execute $p$
      create policy "appointments_select_active_staff" on public.appointments
        for select to authenticated
        using (public.is_active_staff())
    $p$;

    execute $p$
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
        )
    $p$;

    execute $p$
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
        )
    $p$;

    execute $p$
      create policy "appointments_delete_management" on public.appointments
        for delete to authenticated
        using (
          public.is_active_staff()
          and public.current_staff_role() = any (array[
            'super_admin'::public.staff_role,
            'admin'::public.staff_role,
            'operations_manager'::public.staff_role
          ])
        )
    $p$;
  end if;

  if to_regclass('public.client_feedback') is not null then
    execute 'revoke all on table public.client_feedback from anon';
    execute 'revoke truncate on table public.client_feedback from authenticated';
    execute 'alter table public.client_feedback enable row level security';

    execute 'drop policy if exists "client_feedback_select_active_staff" on public.client_feedback';
    execute 'drop policy if exists "client_feedback_insert_active_staff" on public.client_feedback';
    execute 'drop policy if exists "client_feedback_update_management" on public.client_feedback';
    execute 'drop policy if exists "client_feedback_delete_super_admin" on public.client_feedback';

    execute $p$
      create policy "client_feedback_select_active_staff" on public.client_feedback
        for select to authenticated
        using (public.is_active_staff())
    $p$;

    execute $p$
      create policy "client_feedback_insert_active_staff" on public.client_feedback
        for insert to authenticated
        with check (
          public.is_active_staff()
          and public.current_staff_role() = any (array[
            'super_admin'::public.staff_role,
            'admin'::public.staff_role,
            'operations_manager'::public.staff_role,
            'client_service_officer'::public.staff_role,
            'registration_officer'::public.staff_role,
            'marketing_officer'::public.staff_role
          ])
        )
    $p$;

    execute $p$
      create policy "client_feedback_update_management" on public.client_feedback
        for update to authenticated
        using (
          public.is_active_staff()
          and public.current_staff_role() = any (array[
            'super_admin'::public.staff_role,
            'admin'::public.staff_role,
            'operations_manager'::public.staff_role
          ])
        )
        with check (
          public.is_active_staff()
          and public.current_staff_role() = any (array[
            'super_admin'::public.staff_role,
            'admin'::public.staff_role,
            'operations_manager'::public.staff_role
          ])
        )
    $p$;

    execute $p$
      create policy "client_feedback_delete_super_admin" on public.client_feedback
        for delete to authenticated
        using (
          public.is_active_staff()
          and public.current_staff_role() = 'super_admin'::public.staff_role
        )
    $p$;
  end if;
end $$;

-- ==============================================================================
-- 8. CRITICAL RBAC CONFIGURATION (roles_permissions) & AUDIT LOGS (audit_logs)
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
