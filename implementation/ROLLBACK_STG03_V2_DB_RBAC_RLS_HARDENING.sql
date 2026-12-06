-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-03 V2 EXACT STAGING ROLLBACK SCRIPT
-- Restores the exact recorded pre-migration Staging (lrbegezsemnxzovjpykg)
-- 25-table policy, grant, and RPC baseline captured on 2026-12-06.
--
-- IMPORTANT PRODUCTION GOVERNANCE NOTICE:
--   For Production, rolling back RBAC/RLS hardening re-exposes REC-03
--   (roles_permissions & staff_profiles self-escalation). Production should use
--   a targeted FORWARD-FIX policy update rather than a full rollback.
--   This script is provided and verified strictly to prove Staging reversibility
--   against the recorded 2026-12-06 Staging baseline snapshot.
-- ==============================================================================

begin;

-- 1. Drop STG-03 V2 policies across core tables modified from Staging baseline
drop policy if exists "invoices_select_finance_viewers" on public.invoices;
drop policy if exists "invoices_insert_finance_writers" on public.invoices;
drop policy if exists "invoices_update_finance_writers" on public.invoices;
drop policy if exists "invoices_delete_super_admin" on public.invoices;

drop policy if exists "invoice_items_select_finance_viewers" on public.invoice_items;
drop policy if exists "invoice_items_insert_finance_writers" on public.invoice_items;
drop policy if exists "invoice_items_update_finance_writers" on public.invoice_items;
drop policy if exists "invoice_items_delete_finance_writers" on public.invoice_items;

drop policy if exists "payments_select_finance_viewers" on public.payments;
drop policy if exists "payments_insert_finance_writers" on public.payments;
drop policy if exists "payments_update_finance_writers" on public.payments;
drop policy if exists "payments_delete_super_admin" on public.payments;

drop policy if exists "expenses_select_finance_viewers" on public.expenses;
drop policy if exists "expenses_insert_finance_writers" on public.expenses;
drop policy if exists "expenses_update_finance_writers" on public.expenses;
drop policy if exists "expenses_delete_super_admin" on public.expenses;

drop policy if exists "vendors_select_finance_viewers" on public.vendors;
drop policy if exists "vendors_insert_finance_writers" on public.vendors;
drop policy if exists "vendors_update_finance_writers" on public.vendors;
drop policy if exists "vendors_delete_super_admin" on public.vendors;

drop policy if exists "quotations_select_authorized" on public.quotations;
drop policy if exists "quotations_insert_authorized" on public.quotations;
drop policy if exists "quotations_update_authorized" on public.quotations;
drop policy if exists "quotations_delete_super_admin" on public.quotations;

drop policy if exists "quotation_items_select_authorized" on public.quotation_items;
drop policy if exists "quotation_items_insert_authorized" on public.quotation_items;
drop policy if exists "quotation_items_update_authorized" on public.quotation_items;
drop policy if exists "quotation_items_delete_authorized" on public.quotation_items;

drop policy if exists "clients_select_active_staff" on public.clients;
drop policy if exists "clients_insert_crm_writers" on public.clients;
drop policy if exists "clients_update_crm_writers" on public.clients;
drop policy if exists "clients_delete_super_admin" on public.clients;

drop policy if exists "businesses_select_active_staff" on public.businesses;
drop policy if exists "businesses_insert_authorized" on public.businesses;
drop policy if exists "businesses_update_authorized" on public.businesses;
drop policy if exists "businesses_delete_super_admin" on public.businesses;

drop policy if exists "leads_select_crm_viewers" on public.leads;
drop policy if exists "leads_insert_crm_staff" on public.leads;
drop policy if exists "leads_update_crm_staff" on public.leads;
drop policy if exists "leads_delete_super_admin" on public.leads;

drop policy if exists "follow_ups_select_active_staff" on public.follow_ups;
drop policy if exists "follow_ups_insert_non_viewer_staff" on public.follow_ups;
drop policy if exists "follow_ups_update_non_viewer_staff" on public.follow_ups;
drop policy if exists "follow_ups_delete_management" on public.follow_ups;

drop policy if exists "service_requests_select_authorized" on public.service_requests;
drop policy if exists "service_requests_insert_authorized" on public.service_requests;
drop policy if exists "service_requests_update_authorized" on public.service_requests;
drop policy if exists "service_requests_delete_super_admin" on public.service_requests;

drop policy if exists "cac_applications_select_authorized" on public.cac_applications;
drop policy if exists "cac_applications_insert_authorized" on public.cac_applications;
drop policy if exists "cac_applications_update_authorized" on public.cac_applications;
drop policy if exists "cac_applications_delete_super_admin" on public.cac_applications;

drop policy if exists "tasks_select_active_staff" on public.tasks;
drop policy if exists "tasks_insert_non_viewer_staff" on public.tasks;
drop policy if exists "tasks_update_non_viewer_staff" on public.tasks;
drop policy if exists "tasks_delete_management" on public.tasks;

drop policy if exists "documents_select_authorized" on public.documents;
drop policy if exists "documents_insert_authorized" on public.documents;
drop policy if exists "documents_update_authorized" on public.documents;
drop policy if exists "documents_delete_management" on public.documents;

drop policy if exists "roles_permissions_select_active_staff" on public.roles_permissions;
drop policy if exists "roles_permissions_insert_super_admin" on public.roles_permissions;
drop policy if exists "roles_permissions_update_super_admin" on public.roles_permissions;
drop policy if exists "roles_permissions_delete_super_admin" on public.roles_permissions;

drop policy if exists "Superadmin can manage staff profiles" on public.staff_profiles;

-- 2. Restore exact pre-migration Staging policies recorded in 2026-12-06 baseline snapshot
create policy "Active staff full access on invoices" on public.invoices for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on invoice_items" on public.invoice_items for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on payments" on public.payments for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on expenses" on public.expenses for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on vendors" on public.vendors for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on quotations" on public.quotations for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on quotation_items" on public.quotation_items for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on clients" on public.clients for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on businesses" on public.businesses for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());

create policy "leads_select_active_staff" on public.leads for select to authenticated using (public.is_active_staff());
create policy "leads_update_crm_staff" on public.leads for update to authenticated
  using (public.is_active_staff() and public.current_staff_role() = any (array['super_admin'::public.staff_role, 'admin'::public.staff_role, 'operations_manager'::public.staff_role, 'client_service_officer'::public.staff_role, 'marketing_officer'::public.staff_role]))
  with check (public.is_active_staff() and public.current_staff_role() = any (array['super_admin'::public.staff_role, 'admin'::public.staff_role, 'operations_manager'::public.staff_role, 'client_service_officer'::public.staff_role, 'marketing_officer'::public.staff_role]));

create policy "Active staff full access on follow_ups" on public.follow_ups for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on service_requests" on public.service_requests for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on cac_applications" on public.cac_applications for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on tasks" on public.tasks for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on documents" on public.documents for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on roles_permissions" on public.roles_permissions for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Superadmin can manage staff profiles" on public.staff_profiles for all to authenticated using (public.current_staff_role() = 'super_admin'::public.staff_role);

-- 3. Restore exact pre-migration Staging table grants recorded in 2026-12-06 baseline snapshot
grant truncate on table
  public.clients,
  public.businesses,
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
  public.vendors,
  public.financial_budgets,
  public.projected_expenses,
  public.roles_permissions,
  public.staff_profiles,
  public.staff_change_requests
to authenticated;

do $$
begin
  if to_regclass('public.appointments') is not null then
    execute 'grant truncate on table public.appointments to authenticated';
  end if;
  if to_regclass('public.client_feedback') is not null then
    execute 'grant truncate on table public.client_feedback to authenticated';
  end if;
end $$;

revoke delete on table public.leads from authenticated;
grant all on table public.staff_profiles, public.staff_change_requests to anon;

-- 4. Restore prior clear_own_password_change_flag() definition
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
begin
  v_caller_auth_uid := auth.uid();
  if v_caller_auth_uid is null then
    raise exception 'Unauthorized: Caller session is unauthenticated'
      using errcode = '42501';
  end if;

  select id, email, full_name
  into v_staff_id, v_staff_email, v_staff_name
  from public.staff_profiles
  where auth_uid = v_caller_auth_uid;

  if v_staff_id is null then
    raise exception 'Forbidden: No staff profile linked to active authenticated identity'
      using errcode = '42501';
  end if;

  update public.staff_profiles
  set must_change_password = false,
      updated_at = now()
  where id = v_staff_id;

  begin
    insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
    values (v_staff_id, v_staff_email, 'staff_first_login_password_changed', 'staff_profile', v_staff_id, jsonb_build_object('must_change_password', true), jsonb_build_object('must_change_password', false));

    insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
    values ('staff_profile', v_staff_id, 'staff', v_staff_id, 'password_changed', 'First-login permanent password established for ' || coalesce(v_staff_name, v_staff_email), jsonb_build_object('status', 'completed'));
  exception when others then
    null;
  end;

  return jsonb_build_object('success', true, 'staff_id', v_staff_id, 'must_change_password', false);
end;
$$;

revoke all on function public.clear_own_password_change_flag() from public, anon;
grant execute on function public.clear_own_password_change_flag() to authenticated;

commit;
