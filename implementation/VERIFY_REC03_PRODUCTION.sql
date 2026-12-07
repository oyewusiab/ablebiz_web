-- ==============================================================================
-- ABLEBIZ — REC-03 POST-MIGRATION READ-ONLY VERIFICATION SCRIPT
-- File: implementation/VERIFY_REC03_PRODUCTION.sql
-- Safe to execute with --read-only after applying
-- implementation/MIGRATION_REC03_EMERGENCY_PRIVILEGE_ESCALATION_REMEDIATION.sql
-- Expected: all_passed = true and failed_checks = 0.
-- ==============================================================================

with checks as (
  -- 1. Unsafe self-UPDATE policy absent on staff_profiles
  select
    'V01_no_unsafe_staff_self_update_policy' as check_id,
    (
      select count(*) = 0
      from pg_policies
      where schemaname = 'public'
        and tablename = 'staff_profiles'
        and (
          policyname = 'Staff can update own password flag'
          or (cmd in ('UPDATE', 'ALL') and coalesce(qual, '') ilike '%auth_uid = auth.uid()%')
        )
    ) as passed,
    (
      select coalesce(string_agg(policyname || ' (' || cmd || ')', ', '), 'none')
      from pg_policies
      where schemaname = 'public' and tablename = 'staff_profiles'
    ) as observed

  union all

  -- 2. Expected staff_profiles policies present
  select
    'V02_staff_profiles_policies_present' as check_id,
    (
      select count(*) = 2
      from pg_policies
      where schemaname = 'public'
        and tablename = 'staff_profiles'
        and policyname in ('Staff can read all active profiles', 'Superadmin can manage staff profiles')
    ) as passed,
    (
      select count(*)::text || ' policies'
      from pg_policies
      where schemaname = 'public' and tablename = 'staff_profiles'
    ) as observed

  union all

  -- 3. Legacy rogue trigger trg_sync_staff_to_admin_user and function removed
  select
    'V03_legacy_sync_staff_trigger_removed' as check_id,
    (
      not exists (
        select 1
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname = 'staff_profiles'
          and t.tgname = 'trg_sync_staff_to_admin_user'
      )
      and to_regprocedure('public.sync_staff_to_admin_user()') is null
    ) as passed,
    'func_present=' || (to_regprocedure('public.sync_staff_to_admin_user()') is not null)::text as observed

  union all

  -- 4. Hardened BEFORE guard and AFTER column-scoped executive sync triggers present
  select
    'V04_hardened_staff_triggers_present' as check_id,
    (
      exists (
        select 1
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname = 'staff_profiles'
          and t.tgname = 'trg_guard_staff_profile_privileged_fields'
          and t.tgenabled = 'O'
      )
      and exists (
        select 1
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname = 'staff_profiles'
          and t.tgname = 'trg_sync_executive_staff_to_admin_users'
          and t.tgenabled = 'O'
          and pg_get_triggerdef(t.oid) ilike '%AFTER INSERT OR UPDATE OF%'
      )
    ) as passed,
    (
      select coalesce(string_agg(t.tgname, ', ' order by t.tgname), 'none')
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal and n.nspname = 'public' and c.relname = 'staff_profiles'
    ) as observed

  union all

  -- 5. Zero active admin_users linked to non-executive, inactive, or unprovisioned staff_profiles
  select
    'V05_zero_non_exec_active_admin_users' as check_id,
    (
      select count(*) = 0
      from public.admin_users au
      join public.staff_profiles sp
        on (au.auth_uid is not null and sp.auth_uid = au.auth_uid)
        or (
          lower(trim(sp.email)) = lower(trim(au.email))
          and (au.auth_uid is null or sp.auth_uid is null or sp.auth_uid = au.auth_uid)
        )
      where au.is_active = true
        and (
          sp.is_active is not true
          or (sp.auth_status is not null and lower(trim(sp.auth_status)) not in ('provisioned', 'active'))
          or sp.role not in ('super_admin'::public.staff_role, 'admin'::public.staff_role)
        )
    ) as passed,
    (
      select 'mismatch_count=' || count(*)::text
      from public.admin_users au
      join public.staff_profiles sp
        on (au.auth_uid is not null and sp.auth_uid = au.auth_uid)
        or (
          lower(trim(sp.email)) = lower(trim(au.email))
          and (au.auth_uid is null or sp.auth_uid is null or sp.auth_uid = au.auth_uid)
        )
      where au.is_active = true
        and (
          sp.is_active is not true
          or (sp.auth_status is not null and lower(trim(sp.auth_status)) not in ('provisioned', 'active'))
          or sp.role not in ('super_admin'::public.staff_role, 'admin'::public.staff_role)
        )
    ) as observed

  union all

  -- 6. Blanket roles_permissions policy removed and replaced with 4 least-privilege policies
  select
    'V06_roles_permissions_least_privilege' as check_id,
    (
      not exists (
        select 1
        from pg_policies
        where schemaname = 'public'
          and tablename = 'roles_permissions'
          and policyname = 'Active staff full access on roles_permissions'
      )
      and (
        select count(*) = 4
        from pg_policies
        where schemaname = 'public'
          and tablename = 'roles_permissions'
          and policyname in (
            'roles_permissions_select_active_staff',
            'roles_permissions_insert_super_admin',
            'roles_permissions_update_super_admin',
            'roles_permissions_delete_super_admin'
          )
      )
    ) as passed,
    (
      select coalesce(string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname), 'none')
      from pg_policies
      where schemaname = 'public' and tablename = 'roles_permissions'
    ) as observed

  union all

  -- 7. Zero anon or authenticated TRUNCATE grants across all 25 protected internal tables
  select
    'V07_zero_truncate_on_25_internal_tables' as check_id,
    (
      select count(*) = 0
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array[
          'staff_profiles','roles_permissions','admin_users','staff_change_requests',
          'audit_logs','activity_timeline','expense_allocation_audit_logs',
          'clients','businesses','leads','follow_ups','service_requests','cac_applications',
          'tasks','documents','quotations','quotation_items','invoices','invoice_items',
          'payments','expenses','expense_receipt_allocations','vendors','financial_budgets','projected_expenses'
        ])
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
    ) as passed,
    (
      select 'remaining_truncate_tables=' || count(*)::text
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array[
          'staff_profiles','roles_permissions','admin_users','staff_change_requests',
          'audit_logs','activity_timeline','expense_allocation_audit_logs',
          'clients','businesses','leads','follow_ups','service_requests','cac_applications',
          'tasks','documents','quotations','quotation_items','invoices','invoice_items',
          'payments','expenses','expense_receipt_allocations','vendors','financial_budgets','projected_expenses'
        ])
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
    ) as observed

  union all

  -- 8. Zero anon privileges on the 7 REC-03 identity/RBAC/admin/audit tables
  select
    'V08_zero_anon_grants_on_7_security_tables' as check_id,
    (
      select count(*) = 0
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array[
          'staff_profiles','roles_permissions','admin_users','staff_change_requests',
          'audit_logs','activity_timeline','expense_allocation_audit_logs'
        ])
        and (
          has_table_privilege('anon', c.oid, 'SELECT')
          or has_table_privilege('anon', c.oid, 'INSERT')
          or has_table_privilege('anon', c.oid, 'UPDATE')
          or has_table_privilege('anon', c.oid, 'DELETE')
          or has_table_privilege('anon', c.oid, 'TRUNCATE')
        )
    ) as passed,
    (
      select 'tables_with_anon_privs=' || count(*)::text
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = any (array[
          'staff_profiles','roles_permissions','admin_users','staff_change_requests',
          'audit_logs','activity_timeline','expense_allocation_audit_logs'
        ])
        and (
          has_table_privilege('anon', c.oid, 'SELECT')
          or has_table_privilege('anon', c.oid, 'INSERT')
          or has_table_privilege('anon', c.oid, 'UPDATE')
          or has_table_privilege('anon', c.oid, 'DELETE')
          or has_table_privilege('anon', c.oid, 'TRUNCATE')
        )
    ) as observed

  union all

  -- 9. All 5 REC-03 SECURITY DEFINER functions pinned to search_path = public, pg_temp and properly granted
  select
    'V09_security_definer_functions_hardened' as check_id,
    (
      (
        select count(*) = 5
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in (
            'is_active_staff',
            'current_staff_role',
            'clear_own_password_change_flag',
            'guard_staff_profile_privileged_fields',
            'sync_executive_staff_to_admin_users'
          )
          and p.prosecdef = true
          and 'search_path=public, pg_temp' = any(p.proconfig)
      )
      and not has_function_privilege('anon', 'public.clear_own_password_change_flag()'::regprocedure, 'EXECUTE')
      and has_function_privilege('authenticated', 'public.clear_own_password_change_flag()'::regprocedure, 'EXECUTE')
      and has_function_privilege('anon', 'public.is_active_staff()'::regprocedure, 'EXECUTE')
      and has_function_privilege('authenticated', 'public.is_active_staff()'::regprocedure, 'EXECUTE')
      and not has_function_privilege('anon', 'public.current_staff_role()'::regprocedure, 'EXECUTE')
      and has_function_privilege('authenticated', 'public.current_staff_role()'::regprocedure, 'EXECUTE')
    ) as passed,
    (
      select 'hardened_secdef_count=' || count(*)::text || '/5'
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'is_active_staff',
          'current_staff_role',
          'clear_own_password_change_flag',
          'guard_staff_profile_privileged_fields',
          'sync_executive_staff_to_admin_users'
        )
        and p.prosecdef = true
        and 'search_path=public, pg_temp' = any(p.proconfig)
    ) as observed
)
select jsonb_build_object(
  'all_passed', bool_and(passed),
  'passed_checks', count(*) filter (where passed),
  'failed_checks', count(*) filter (where not passed),
  'checks', jsonb_agg(jsonb_build_object('check_id', check_id, 'passed', passed, 'observed', observed) order by check_id)
) as verification_summary
from checks;
