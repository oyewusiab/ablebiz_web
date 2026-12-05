-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-03 ROLLBACK SCRIPT
-- Restores pre-STG-03 staging policies if rollback is ever required
-- NOTE: Only use in emergency rollback; leaves STG-03 open if executed.
-- ==============================================================================

begin;

-- Drop STG-03 granular policies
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

-- Restore prior blanket active-staff policies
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
create policy "Active staff full access on follow_ups" on public.follow_ups for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on service_requests" on public.service_requests for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on cac_applications" on public.cac_applications for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on tasks" on public.tasks for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on documents" on public.documents for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());
create policy "Active staff full access on roles_permissions" on public.roles_permissions for all to authenticated using (public.is_active_staff()) with check (public.is_active_staff());

commit;
