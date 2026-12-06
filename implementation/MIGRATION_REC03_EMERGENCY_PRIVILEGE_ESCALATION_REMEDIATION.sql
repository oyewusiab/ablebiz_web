-- ==============================================================================
-- ABLEBIZ — REC-03 EMERGENCY SECURITY REMEDIATION MIGRATION
-- File: implementation/MIGRATION_REC03_EMERGENCY_PRIVILEGE_ESCALATION_REMEDIATION.sql
-- Scope: Narrowly scoped, idempotent, fail-closed remediation for REC-03 ONLY.
--        Does NOT include unrelated STG-03 general RBAC table policy rewrites.
--
-- Remediates all 5 confirmed REC-03 weaknesses:
--   1. Drops unsafe self-UPDATE policy "Staff can update own password flag" on
--      public.staff_profiles, enforces active super_admin write RLS, and adds a
--      BEFORE INSERT/UPDATE defense-in-depth trigger preventing unauthorized
--      modification of privileged fields (role, is_active, auth_uid, auth_status,
--      email).
--   2. Drops legacy rogue Production trigger trg_sync_staff_to_admin_user and
--      function public.sync_staff_to_admin_user(), hardens
--      public.sync_executive_staff_to_admin_users() (explicit authorization
--      guard, SET search_path = public, pg_temp, column-scoped trigger firing,
--      auth_uid collision protection), and deactivates any non-executive or
--      inactive staff rows previously promoted into public.admin_users.
--   3. Replaces blanket "Active staff full access on roles_permissions" with
--      least-privilege RLS (active staff SELECT; active super_admin writes).
--   4. Revokes inappropriate TRUNCATE privileges from anon and authenticated on
--      affected internal tables (and all anon table privileges on REC-03
--      identity, RBAC, admin, and audit tables).
--   5. Hardens public.clear_own_password_change_flag() (and core auth helpers
--      public.is_active_staff() / public.current_staff_role()) with safe
--      search_path and strict active + provisioned account checks.
--
-- Transaction behavior: Executes atomically in a single transaction (BEGIN/COMMIT).
-- Rollback policy: FORWARD-FIX ONLY. Never restore the vulnerable policies or
--                  the legacy trg_sync_staff_to_admin_user trigger.
-- ==============================================================================

begin;

-- ==============================================================================
-- 0. PREFLIGHT DEPENDENCY CHECK (FAIL-CLOSED IF REQUIRED OBJECTS ARE MISSING)
-- ==============================================================================
do $$
declare
  v_missing_tables text[] := array[]::text[];
  v_missing_cols text[] := array[]::text[];
  v_tbl text;
  v_col text;
  v_required_tables text[] := array[
    'staff_profiles',
    'roles_permissions',
    'admin_users',
    'staff_change_requests',
    'audit_logs',
    'activity_timeline',
    'expense_allocation_audit_logs',
    'clients',
    'businesses',
    'leads',
    'follow_ups',
    'service_requests',
    'cac_applications',
    'tasks',
    'documents',
    'quotations',
    'quotation_items',
    'invoices',
    'invoice_items',
    'payments',
    'expenses',
    'expense_receipt_allocations',
    'vendors',
    'financial_budgets',
    'projected_expenses'
  ];
  v_required_staff_cols text[] := array[
    'id',
    'auth_uid',
    'email',
    'full_name',
    'role',
    'is_active',
    'must_change_password',
    'auth_status',
    'updated_at'
  ];
begin
  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'staff_role'
  ) then
    raise exception 'PREFLIGHT_FAILED: Required enum public.staff_role is missing.';
  end if;

  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'admin_role'
  ) then
    raise exception 'PREFLIGHT_FAILED: Required enum public.admin_role is missing.';
  end if;

  foreach v_tbl in array v_required_tables loop
    if to_regclass('public.' || v_tbl) is null then
      v_missing_tables := array_append(v_missing_tables, v_tbl);
    end if;
  end loop;

  if coalesce(array_length(v_missing_tables, 1), 0) > 0 then
    raise exception 'PREFLIGHT_FAILED: Required tables missing: %', array_to_string(v_missing_tables, ', ');
  end if;

  foreach v_col in array v_required_staff_cols loop
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'staff_profiles'
        and column_name = v_col
    ) then
      v_missing_cols := array_append(v_missing_cols, v_col);
    end if;
  end loop;

  if coalesce(array_length(v_missing_cols, 1), 0) > 0 then
    raise exception 'PREFLIGHT_FAILED: Required public.staff_profiles columns missing: %', array_to_string(v_missing_cols, ', ');
  end if;
end $$;

-- ==============================================================================
-- 1. HARDEN CORE AUTHORIZATION HELPERS (SAFE search_path + PROVISIONED CHECK)
-- ==============================================================================
create or replace function public.is_active_staff()
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return false;
  end if;

  return exists (
    select 1
    from public.staff_profiles
    where auth_uid = auth.uid()
      and is_active = true
      and (
        auth_status is null
        or lower(trim(auth_status)) in ('provisioned', 'active')
      )
  );
end;
$$;

-- Retain anon execute on is_active_staff() because public.campaigns policy
-- "Public can view visible campaigns" evaluates is_active_staff() for anon.
revoke all on function public.is_active_staff() from public;
grant execute on function public.is_active_staff() to anon, authenticated;

create or replace function public.current_staff_role()
returns public.staff_role
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.staff_role;
begin
  if auth.uid() is null then
    return null;
  end if;

  select role
  into v_role
  from public.staff_profiles
  where auth_uid = auth.uid()
    and is_active = true
    and (
      auth_status is null
      or lower(trim(auth_status)) in ('provisioned', 'active')
    )
  limit 1;

  return v_role;
end;
$$;

revoke all on function public.current_staff_role() from public, anon;
grant execute on function public.current_staff_role() to authenticated;

-- ==============================================================================
-- 2. PRIVILEGE & TRUNCATE REVOCATION ON AFFECTED INTERNAL TABLES
-- ==============================================================================
-- 2a. Strictly internal identity, RBAC, admin, and audit tables:
--     No anon table access and no authenticated TRUNCATE.
revoke all on table
  public.staff_profiles,
  public.roles_permissions,
  public.admin_users,
  public.staff_change_requests,
  public.audit_logs,
  public.activity_timeline,
  public.expense_allocation_audit_logs
from anon;

revoke truncate on table
  public.staff_profiles,
  public.roles_permissions,
  public.admin_users,
  public.staff_change_requests,
  public.audit_logs,
  public.activity_timeline,
  public.expense_allocation_audit_logs
from authenticated;

-- Ensure authenticated cannot directly write to public.admin_users
revoke insert, update, delete, truncate, references, trigger on table public.admin_users from authenticated;

-- 2b. Protected core operational/financial internal tables:
--     Revoke TRUNCATE ONLY (do NOT alter unrelated DML grants or RLS policies).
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
  public.vendors,
  public.financial_budgets,
  public.projected_expenses
from anon, authenticated;

-- Ensure RLS is explicitly enabled on REC-03 security-critical tables
alter table public.staff_profiles enable row level security;
alter table public.roles_permissions enable row level security;
alter table public.admin_users enable row level security;
alter table public.staff_change_requests enable row level security;

-- ==============================================================================
-- 3. STAFF_PROFILES RLS HARDENING & PRIVILEGED-FIELD GUARD TRIGGER
-- ==============================================================================
-- Remove the confirmed vulnerable row-wide self-UPDATE policy
drop policy if exists "Staff can update own password flag" on public.staff_profiles;
drop policy if exists "Staff can read all active profiles" on public.staff_profiles;
drop policy if exists "Superadmin can manage staff profiles" on public.staff_profiles;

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

-- Defense-in-depth BEFORE INSERT/UPDATE trigger:
-- Prevents any non-super_admin authenticated caller (or anon) from inserting a
-- staff profile or modifying privileged columns (role, is_active, auth_uid,
-- auth_status, email), while allowing service_role / DBA operations and narrow
-- non-privileged self-service RPCs (must_change_password, phone, HR metadata).
create or replace function public.guard_staff_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_role text;
  v_caller_uid uuid;
  v_privileged_change boolean;
  v_is_super_admin boolean;
begin
  v_privileged_change := (tg_op = 'INSERT')
    or (new.role is distinct from old.role)
    or (new.is_active is distinct from old.is_active)
    or (new.auth_uid is distinct from old.auth_uid)
    or (new.auth_status is distinct from old.auth_status)
    or (lower(trim(coalesce(new.email, ''))) is distinct from lower(trim(coalesce(old.email, ''))));

  if not v_privileged_change then
    return new;
  end if;

  v_caller_role := coalesce(nullif(auth.role(), ''), '');

  if current_setting('role', true) = 'anon' or v_caller_role = 'anon' then
    raise exception 'Forbidden: Anonymous callers cannot modify staff_profiles'
      using errcode = '42501';
  end if;

  if current_setting('role', true) = 'authenticated' or v_caller_role = 'authenticated' then
    v_caller_uid := auth.uid();
    if v_caller_uid is null then
      raise exception 'Unauthorized: Missing authenticated identity for staff_profiles modification'
        using errcode = '42501';
    end if;

    select exists (
      select 1
      from public.staff_profiles sp
      where sp.auth_uid = v_caller_uid
        and sp.is_active = true
        and (
          sp.auth_status is null
          or lower(trim(sp.auth_status)) in ('provisioned', 'active')
        )
        and sp.role = 'super_admin'::public.staff_role
    ) into v_is_super_admin;

    if not coalesce(v_is_super_admin, false) then
      raise exception 'Forbidden: Only active super_admin or service_role may modify privileged staff_profiles fields'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_staff_profile_privileged_fields() from public, anon, authenticated;

drop trigger if exists trg_guard_staff_profile_privileged_fields on public.staff_profiles;
create trigger trg_guard_staff_profile_privileged_fields
  before insert or update on public.staff_profiles
  for each row
  execute function public.guard_staff_profile_privileged_fields();

-- ==============================================================================
-- 4. PROFILE SYNCHRONIZATION TRIGGER HARDENING (admin_users)
-- ==============================================================================
-- 4a. Remove the legacy Production trigger that unconditionally promoted ALL
--     staff roles into public.admin_users on any INSERT/UPDATE.
drop trigger if exists trg_sync_staff_to_admin_user on public.staff_profiles;
drop function if exists public.sync_staff_to_admin_user();

-- 4b. Harden sync_executive_staff_to_admin_users() with safe search_path,
--     explicit caller authorization guard, auth_status verification, and
--     auth_uid collision protection.
create or replace function public.sync_executive_staff_to_admin_users()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_role text;
  v_caller_uid uuid;
  v_is_authorized_caller boolean := false;
  v_is_provisioned_exec boolean := false;
begin
  v_caller_role := coalesce(nullif(auth.role(), ''), '');

  if current_setting('role', true) = 'anon' or v_caller_role = 'anon' then
    raise exception 'Forbidden: Anonymous callers cannot synchronize admin_users'
      using errcode = '42501';
  end if;

  if current_setting('role', true) = 'authenticated' or v_caller_role = 'authenticated' then
    v_caller_uid := auth.uid();
    if v_caller_uid is null then
      raise exception 'Unauthorized: Missing authenticated identity for admin_users synchronization'
        using errcode = '42501';
    end if;

    -- Allow ONLY if:
    -- (A) caller is a DIFFERENT active provisioned super_admin modifying another staff row (sp.id <> new.id so a self-promoted NEW row is never trusted), OR
    -- (B) caller is updating their OWN row and was ALREADY an active provisioned super_admin BEFORE the update (checked via OLD).
    select (
      exists (
        select 1
        from public.staff_profiles sp
        where sp.id <> new.id
          and sp.auth_uid = v_caller_uid
          and sp.is_active = true
          and (
            sp.auth_status is null
            or lower(trim(sp.auth_status)) in ('provisioned', 'active')
          )
          and sp.role = 'super_admin'::public.staff_role
      )
      or (
        tg_op = 'UPDATE'
        and old.auth_uid = v_caller_uid
        and old.is_active is true
        and (
          old.auth_status is null
          or lower(trim(old.auth_status)) in ('provisioned', 'active')
        )
        and old.role = 'super_admin'::public.staff_role
      )
    ) into v_is_authorized_caller;

    if not coalesce(v_is_authorized_caller, false) then
      raise exception 'Forbidden: Unauthorized profile synchronization into admin_users blocked'
        using errcode = '42501';
    end if;
  end if;

  -- 1. If staff email changed, update existing linked admin_users record safely
  if tg_op = 'UPDATE' and lower(trim(coalesce(old.email, ''))) is distinct from lower(trim(coalesce(new.email, ''))) then
    update public.admin_users
    set email = lower(trim(new.email)),
        updated_at = now()
    where (
      lower(trim(email)) = lower(trim(old.email))
      or (new.auth_uid is not null and auth_uid = new.auth_uid)
    )
      and (auth_uid is null or auth_uid = new.auth_uid);
  end if;

  v_is_provisioned_exec := (
    new.auth_uid is not null
    and new.is_active is true
    and (
      new.auth_status is null
      or lower(trim(new.auth_status)) in ('provisioned', 'active')
    )
    and new.role in ('super_admin'::public.staff_role, 'admin'::public.staff_role)
  );

  -- 2. Only active, provisioned executives (super_admin / admin) may be active in admin_users
  if v_is_provisioned_exec then
    insert into public.admin_users (auth_uid, email, name, role, is_active)
    values (
      new.auth_uid,
      lower(trim(new.email)),
      new.full_name,
      (case
        when new.role = 'super_admin'::public.staff_role then 'superadmin'::public.admin_role
        else 'admin'::public.admin_role
      end),
      true
    )
    on conflict (email) do update set
      auth_uid   = coalesce(public.admin_users.auth_uid, excluded.auth_uid),
      name       = excluded.name,
      role       = excluded.role,
      is_active  = true,
      updated_at = now()
    where public.admin_users.auth_uid is null
       or public.admin_users.auth_uid = excluded.auth_uid;
  else
    -- 3. Non-executive, inactive, unprovisioned, or unlinked staff must NOT remain active in admin_users
    update public.admin_users
    set is_active = false,
        updated_at = now()
    where is_active = true
      and (
        (new.auth_uid is not null and auth_uid = new.auth_uid)
        or (tg_op = 'UPDATE' and old.auth_uid is not null and auth_uid = old.auth_uid)
        or (
          lower(trim(email)) = lower(trim(new.email))
          and (
            auth_uid is null
            or auth_uid = new.auth_uid
            or (tg_op = 'UPDATE' and auth_uid = old.auth_uid)
          )
        )
      );
  end if;

  return new;
end;
$$;

revoke all on function public.sync_executive_staff_to_admin_users() from public, anon, authenticated;

-- Fire synchronization ONLY when identity/executive-privilege columns change
drop trigger if exists trg_sync_executive_staff_to_admin_users on public.staff_profiles;
create trigger trg_sync_executive_staff_to_admin_users
  after insert or update of auth_uid, auth_status, email, full_name, role, is_active
  on public.staff_profiles
  for each row
  execute function public.sync_executive_staff_to_admin_users();

-- 4c. Reconcile any existing admin_users rows erroneously activated for
--     non-executive, inactive, or unprovisioned staff_profiles (e.g., from
--     Production's legacy trg_sync_staff_to_admin_user trigger).
--     Does NOT modify standalone legacy admin_users rows without a matching staff_profiles record.
update public.admin_users au
set is_active = false,
    updated_at = now()
where au.is_active = true
  and exists (
    select 1
    from public.staff_profiles sp
    where (
      (au.auth_uid is not null and sp.auth_uid = au.auth_uid)
      or (
        lower(trim(sp.email)) = lower(trim(au.email))
        and (au.auth_uid is null or sp.auth_uid is null or sp.auth_uid = au.auth_uid)
      )
    )
      and (
        sp.is_active is not true
        or (
          sp.auth_status is not null
          and lower(trim(sp.auth_status)) not in ('provisioned', 'active')
        )
        or sp.role not in ('super_admin'::public.staff_role, 'admin'::public.staff_role)
      )
  );

-- ==============================================================================
-- 5. ROLES_PERMISSIONS LEAST-PRIVILEGE RLS HARDENING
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

-- ==============================================================================
-- 6. HARDENED PASSWORD-CHANGE FLAG RPC (clear_own_password_change_flag)
-- ==============================================================================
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
  v_prev_must_change boolean;
begin
  v_caller_auth_uid := auth.uid();
  if v_caller_auth_uid is null then
    raise exception 'Unauthorized: Caller session is unauthenticated'
      using errcode = '42501';
  end if;

  select id, email, full_name, is_active, auth_status, must_change_password
  into v_staff_id, v_staff_email, v_staff_name, v_is_active, v_auth_status, v_prev_must_change
  from public.staff_profiles
  where auth_uid = v_caller_auth_uid
  limit 1;

  if v_staff_id is null then
    raise exception 'Forbidden: No staff profile linked to active authenticated identity'
      using errcode = '42501';
  end if;

  if not coalesce(v_is_active, false) then
    raise exception 'Forbidden: Inactive staff account cannot clear password change flag'
      using errcode = '42501';
  end if;

  if v_auth_status is not null and lower(trim(v_auth_status)) not in ('provisioned', 'active') then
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
      jsonb_build_object('must_change_password', coalesce(v_prev_must_change, true)),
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

commit;
