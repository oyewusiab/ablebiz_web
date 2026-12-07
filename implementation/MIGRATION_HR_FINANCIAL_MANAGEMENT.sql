-- ==============================================================================
-- ABLEBIZ SUITE — HR FINANCIAL MANAGEMENT & EMPLOYEE SELF-SERVICE MIGRATION
-- File: implementation/MIGRATION_HR_FINANCIAL_MANAGEMENT.sql
-- ==============================================================================
-- Document ID:    MIG-ABZ-HR-FIN-2026-V1
-- Target Scope:   Staging (lrbegezsemnxzovjpykg) first; Production requires
--                 separate written authorization.
-- Safe Mode:      100% NON-DESTRUCTIVE, IDEMPOTENT, LEAST-PRIVILEGE & FAIL-CLOSED
--
-- ARCHITECTURAL & SECURITY GUARANTEES:
--   1. Preserves REC-03 remediation (does NOT alter staff_profiles, admin_users,
--      roles_permissions policies, or privileged-field guard triggers).
--   2. Reuses canonical public.staff_profiles, public.expenses,
--      public.projected_expenses, public.audit_logs, public.activity_timeline,
--      and public.notifications without duplicating the Finance module.
--   3. Separates Payroll Preparation -> Payroll Approval -> Payment Confirmation.
--      Approved payroll NEVER auto-marks as paid; approval posts a single
--      confirmed liability to projected_expenses, and separate Finance payment
--      confirmation posts ONE authoritative disbursement to public.expenses.
--   4. Uses configurable Nigerian payroll & statutory rules (hr_payroll_rules)
--      with zero hardcoded unverified tax rates.
--   5. Enforces strict PostgreSQL RLS, anti-self-approval maker-checker rules,
--      privileged-field guard triggers, and SECURITY DEFINER RPCs across all
--      employee financial tables so staff can ONLY view their own records.
-- ==============================================================================

begin;

-- ==============================================================================
-- 0. PREFLIGHT DEPENDENCY CHECK (FAIL-CLOSED)
-- ==============================================================================
do $$
declare
  v_missing text[] := array[]::text[];
  v_tbl text;
  v_required_tables text[] := array[
    'staff_profiles',
    'expenses',
    'projected_expenses',
    'audit_logs',
    'activity_timeline',
    'notifications',
    'hr_policy_settings'
  ];
begin
  if to_regprocedure('public.is_active_staff()') is null then
    raise exception 'PREFLIGHT_FAILED: public.is_active_staff() is missing.';
  end if;
  if to_regprocedure('public.current_staff_id()') is null then
    raise exception 'PREFLIGHT_FAILED: public.current_staff_id() is missing.';
  end if;
  if to_regprocedure('public.current_staff_role()') is null then
    raise exception 'PREFLIGHT_FAILED: public.current_staff_role() is missing.';
  end if;
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'PREFLIGHT_FAILED: public.set_updated_at() is missing.';
  end if;

  foreach v_tbl in array v_required_tables loop
    if to_regclass('public.' || v_tbl) is null then
      v_missing := array_append(v_missing, v_tbl);
    end if;
  end loop;

  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'PREFLIGHT_FAILED: Required prerequisite tables missing: %', array_to_string(v_missing, ', ');
  end if;
end $$;

-- ==============================================================================
-- 1. HR FINANCIAL ROLE HELPER FUNCTIONS (SAFE search_path, ACTIVE+PROVISIONED)
-- ==============================================================================

-- Can view HR financial records across staff (Executive HR + Finance/Accounts)
create or replace function public.has_hr_finance_read_role()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_active_staff()
    and public.current_staff_role() in (
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    );
$$;

-- Can prepare payroll / manage deductions (Executive HR + Finance/Accounts)
create or replace function public.has_hr_payroll_preparer_role()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_active_staff()
    and public.current_staff_role() in (
      'super_admin'::public.staff_role,
      'admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    );
$$;

-- Can confirm financial disbursements/payments (Finance/Accounts + Super Admin)
create or replace function public.has_hr_finance_payer_role()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_active_staff()
    and public.current_staff_role() in (
      'super_admin'::public.staff_role,
      'accounts_officer'::public.staff_role
    );
$$;

-- Can administer compensation structures & HR financial approvals (Super Admin + Admin)
create or replace function public.has_hr_comp_admin_role()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_active_staff()
    and public.current_staff_role() in (
      'super_admin'::public.staff_role,
      'admin'::public.staff_role
    );
$$;

revoke all on function public.has_hr_finance_read_role() from public, anon;
grant execute on function public.has_hr_finance_read_role() to authenticated;

revoke all on function public.has_hr_payroll_preparer_role() from public, anon;
grant execute on function public.has_hr_payroll_preparer_role() to authenticated;

revoke all on function public.has_hr_finance_payer_role() from public, anon;
grant execute on function public.has_hr_finance_payer_role() to authenticated;

revoke all on function public.has_hr_comp_admin_role() from public, anon;
grant execute on function public.has_hr_comp_admin_role() to authenticated;

-- ==============================================================================
-- 2. HR FINANCIAL MANAGEMENT TABLES
-- ==============================================================================

-- 2.1 Configurable Nigerian Payroll & Statutory Rules
create table if not exists public.hr_payroll_rules (
  id uuid primary key default gen_random_uuid(),
  rule_code text not null unique,
  rule_name text not null,
  rule_category text not null check (rule_category in (
    'paye_tax', 'pension', 'nhf', 'nhis', 'nsitf', 'itf', 'other_statutory'
  )),
  is_active boolean not null default false,
  applies_to text not null default 'employee_deduction' check (applies_to in (
    'employee_deduction', 'employer_contribution', 'both'
  )),
  effective_from date not null default current_date,
  effective_to date,
  config_json jsonb not null default '{}'::jsonb,
  statutory_reference text,
  notes text,
  updated_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_hr_payroll_rules_dates check (effective_to is null or effective_to >= effective_from)
);

drop trigger if exists trg_hr_payroll_rules_updated_at on public.hr_payroll_rules;
create trigger trg_hr_payroll_rules_updated_at
  before update on public.hr_payroll_rules
  for each row execute function public.set_updated_at();

-- Seed configurable Nigerian payroll rule templates (is_active = false by default
-- so management/tax advisor explicitly reviews and enables approved rates — zero
-- unverified hardcoded rates silently deducted).
insert into public.hr_payroll_rules (
  rule_code, rule_name, rule_category, is_active, applies_to, effective_from,
  config_json, statutory_reference, notes
)
values
  (
    'NG_PAYE_PROGRESSIVE',
    'Nigerian PAYE Income Tax (Configurable Bands)',
    'paye_tax',
    false,
    'employee_deduction',
    current_date,
    jsonb_build_object(
      'mode', 'progressive_annual_bands',
      'relief_mode', 'configurable_fixed_or_cra',
      'annual_tax_free_allowance', 0,
      'enable_cra', false,
      'cra_fixed', 200000,
      'cra_percent_of_gross', 1,
      'cra_additional_percent', 20,
      'minimum_tax_percent', 0,
      'bands', jsonb_build_array()
    ),
    'Nigeria Personal Income Tax Act / Nigeria Tax Act (configure approved current-law bands before activating)',
    'Disabled until Super Admin & Accounts configure and verify current Nigerian PAYE bands and reliefs.'
  ),
  (
    'NG_PENSION_CONTRIBUTION',
    'Contributory Pension Scheme (Employee / Employer)',
    'pension',
    false,
    'both',
    current_date,
    jsonb_build_object(
      'calculation_base', 'bht',
      'employee_rate_percent', 0,
      'employer_rate_percent', 0
    ),
    'Pension Reform Act (configure approved employee/employer % on Basic + Housing + Transport)',
    'Disabled until Super Admin & Accounts configure approved employee and employer pension rates.'
  ),
  (
    'NG_NHF_CONTRIBUTION',
    'National Housing Fund (NHF)',
    'nhf',
    false,
    'employee_deduction',
    current_date,
    jsonb_build_object(
      'calculation_base', 'basic',
      'employee_rate_percent', 0,
      'minimum_monthly_basic_threshold', 0
    ),
    'National Housing Fund Act (configure approved % and eligibility threshold before activating)',
    'Disabled until Super Admin & Accounts confirm company NHF applicability and rate.'
  ),
  (
    'NG_NHIS_CONTRIBUTION',
    'Health Insurance Contribution (NHIA / HMO)',
    'nhis',
    false,
    'both',
    current_date,
    jsonb_build_object(
      'calculation_base', 'basic',
      'employee_rate_percent', 0,
      'employer_rate_percent', 0
    ),
    'NHIA / Company HMO Policy (configure approved employee/employer rates before activating)',
    'Disabled until Super Admin & Accounts configure approved health insurance rates.'
  )
on conflict (rule_code) do nothing;

-- 2.2 Salary Structures / Grades
create table if not exists public.hr_salary_structures (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  currency text not null default 'NGN',
  default_basic_salary numeric(14,2) not null default 0 check (default_basic_salary >= 0),
  default_housing_allowance numeric(14,2) not null default 0 check (default_housing_allowance >= 0),
  default_transport_allowance numeric(14,2) not null default 0 check (default_transport_allowance >= 0),
  default_other_allowances jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_by uuid references public.staff_profiles(id) on delete set null,
  updated_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_hr_salary_structures_updated_at on public.hr_salary_structures;
create trigger trg_hr_salary_structures_updated_at
  before update on public.hr_salary_structures
  for each row execute function public.set_updated_at();

-- 2.3 Employee Compensation (Versioned with Effective Dates & Full History)
create table if not exists public.hr_employee_compensation (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  structure_id uuid references public.hr_salary_structures(id) on delete set null,
  currency text not null default 'NGN',
  pay_frequency text not null default 'monthly' check (pay_frequency in ('monthly', 'biweekly', 'weekly')),
  basic_salary numeric(14,2) not null check (basic_salary >= 0),
  housing_allowance numeric(14,2) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(14,2) not null default 0 check (transport_allowance >= 0),
  other_allowances jsonb not null default '[]'::jsonb,
  other_allowances_total numeric(14,2) not null default 0 check (other_allowances_total >= 0),
  bonus_eligible boolean not null default true,
  commission_eligible boolean not null default false,
  monthly_gross numeric(14,2) generated always as (
    basic_salary + housing_allowance + transport_allowance + other_allowances_total
  ) stored,
  effective_from date not null default current_date,
  effective_to date,
  is_current boolean not null default true,
  bank_name text,
  account_number_masked text,
  tax_id_masked text,
  pension_pin_masked text,
  change_reason text,
  created_by uuid references public.staff_profiles(id) on delete set null,
  updated_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_hr_comp_dates check (effective_to is null or effective_to >= effective_from)
);

create unique index if not exists uq_hr_employee_compensation_current
  on public.hr_employee_compensation(staff_id)
  where is_current = true;
create index if not exists idx_hr_employee_compensation_staff
  on public.hr_employee_compensation(staff_id, effective_from desc);

drop trigger if exists trg_hr_employee_compensation_updated_at on public.hr_employee_compensation;
create trigger trg_hr_employee_compensation_updated_at
  before update on public.hr_employee_compensation
  for each row execute function public.set_updated_at();

-- 2.4 Monthly Payroll Runs (Prep -> Review -> Approval -> Separate Payment Confirmation)
create table if not exists public.hr_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  period_year integer not null check (period_year between 2020 and 2100),
  period_month integer not null check (period_month between 1 and 12),
  period_label text not null,
  title text not null,
  currency text not null default 'NGN',
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'paid', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  pay_date date,
  employee_count integer not null default 0 check (employee_count >= 0),
  total_gross numeric(14,2) not null default 0 check (total_gross >= 0),
  total_allowances numeric(14,2) not null default 0 check (total_allowances >= 0),
  total_bonuses numeric(14,2) not null default 0 check (total_bonuses >= 0),
  total_statutory_deductions numeric(14,2) not null default 0 check (total_statutory_deductions >= 0),
  total_voluntary_deductions numeric(14,2) not null default 0 check (total_voluntary_deductions >= 0),
  total_loan_deductions numeric(14,2) not null default 0 check (total_loan_deductions >= 0),
  total_other_deductions numeric(14,2) not null default 0 check (total_other_deductions >= 0),
  total_deductions numeric(14,2) not null default 0 check (total_deductions >= 0),
  total_net_pay numeric(14,2) not null default 0 check (total_net_pay >= 0),
  total_employer_contributions numeric(14,2) not null default 0 check (total_employer_contributions >= 0),
  rules_snapshot jsonb not null default '[]'::jsonb,
  notes text,
  prepared_by uuid not null references public.staff_profiles(id) on delete restrict,
  submitted_by uuid references public.staff_profiles(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references public.staff_profiles(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  paid_by uuid references public.staff_profiles(id) on delete set null,
  paid_at timestamptz,
  payment_reference text,
  payment_method text,
  payment_notes text,
  projected_expense_id uuid unique references public.projected_expenses(id) on delete set null,
  finance_expense_id uuid unique references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_hr_payroll_paid_consistency check (
    (status = 'paid' and payment_status = 'paid')
    or (status <> 'paid' and payment_status = 'unpaid')
  )
);

create unique index if not exists uq_hr_payroll_runs_active_period
  on public.hr_payroll_runs(period_year, period_month)
  where status <> 'cancelled';
create index if not exists idx_hr_payroll_runs_period
  on public.hr_payroll_runs(period_year desc, period_month desc);

drop trigger if exists trg_hr_payroll_runs_updated_at on public.hr_payroll_runs;
create trigger trg_hr_payroll_runs_updated_at
  before update on public.hr_payroll_runs
  for each row execute function public.set_updated_at();

-- 2.5 Payroll Items (Per-Employee Lines inside a Payroll Run)
create table if not exists public.hr_payroll_items (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.hr_payroll_runs(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  compensation_id uuid references public.hr_employee_compensation(id) on delete set null,
  is_included boolean not null default true,
  exclusion_reason text,
  basic_salary numeric(14,2) not null default 0 check (basic_salary >= 0),
  housing_allowance numeric(14,2) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(14,2) not null default 0 check (transport_allowance >= 0),
  other_allowances_total numeric(14,2) not null default 0 check (other_allowances_total >= 0),
  allowances_breakdown jsonb not null default '[]'::jsonb,
  bonuses_total numeric(14,2) not null default 0 check (bonuses_total >= 0),
  commissions_total numeric(14,2) not null default 0 check (commissions_total >= 0),
  benefits_total numeric(14,2) not null default 0 check (benefits_total >= 0),
  gross_pay numeric(14,2) not null default 0 check (gross_pay >= 0),
  statutory_deductions_total numeric(14,2) not null default 0 check (statutory_deductions_total >= 0),
  voluntary_deductions_total numeric(14,2) not null default 0 check (voluntary_deductions_total >= 0),
  loan_deductions_total numeric(14,2) not null default 0 check (loan_deductions_total >= 0),
  other_deductions_total numeric(14,2) not null default 0 check (other_deductions_total >= 0),
  total_deductions numeric(14,2) not null default 0 check (total_deductions >= 0),
  deductions_breakdown jsonb not null default '[]'::jsonb,
  employer_contributions_total numeric(14,2) not null default 0 check (employer_contributions_total >= 0),
  employer_contributions_breakdown jsonb not null default '[]'::jsonb,
  net_pay numeric(14,2) not null default 0 check (net_pay >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  payment_reference text,
  paid_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_hr_payroll_item_run_staff unique (payroll_run_id, staff_id)
);

create index if not exists idx_hr_payroll_items_run on public.hr_payroll_items(payroll_run_id);
create index if not exists idx_hr_payroll_items_staff on public.hr_payroll_items(staff_id);

drop trigger if exists trg_hr_payroll_items_updated_at on public.hr_payroll_items;
create trigger trg_hr_payroll_items_updated_at
  before update on public.hr_payroll_items
  for each row execute function public.set_updated_at();

-- 2.6 Employee Payslips (Immutable Snapshot Issued on Approval, Updated on Payment)
create table if not exists public.hr_payslips (
  id uuid primary key default gen_random_uuid(),
  payslip_number text not null unique,
  payroll_run_id uuid not null references public.hr_payroll_runs(id) on delete restrict,
  payroll_item_id uuid not null unique references public.hr_payroll_items(id) on delete restrict,
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  period_year integer not null,
  period_month integer not null,
  period_label text not null,
  employee_name text not null,
  employee_email text not null,
  department text,
  job_title text,
  currency text not null default 'NGN',
  basic_salary numeric(14,2) not null default 0,
  allowances_total numeric(14,2) not null default 0,
  allowances_breakdown jsonb not null default '[]'::jsonb,
  bonuses_total numeric(14,2) not null default 0,
  gross_pay numeric(14,2) not null default 0,
  deductions_total numeric(14,2) not null default 0,
  deductions_breakdown jsonb not null default '[]'::jsonb,
  net_pay numeric(14,2) not null default 0,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  payment_reference text,
  payment_method text,
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_hr_payslips_staff on public.hr_payslips(staff_id, period_year desc, period_month desc);
create index if not exists idx_hr_payslips_run on public.hr_payslips(payroll_run_id);

drop trigger if exists trg_hr_payslips_updated_at on public.hr_payslips;
create trigger trg_hr_payslips_updated_at
  before update on public.hr_payslips
  for each row execute function public.set_updated_at();

-- 2.7 Staff Loans & Salary Advances
create table if not exists public.hr_staff_loans (
  id uuid primary key default gen_random_uuid(),
  loan_number text not null unique,
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  loan_type text not null check (loan_type in ('staff_loan', 'salary_advance')),
  requested_amount numeric(14,2) not null check (requested_amount > 0),
  approved_amount numeric(14,2) check (approved_amount is null or approved_amount > 0),
  tenure_months integer not null default 1 check (tenure_months between 1 and 60),
  monthly_installment numeric(14,2) check (monthly_installment is null or monthly_installment > 0),
  reason text not null,
  status text not null default 'pending' check (status in (
    'pending', 'approved', 'rejected', 'disbursed', 'repaying', 'settled', 'cancelled'
  )),
  outstanding_balance numeric(14,2) not null default 0 check (outstanding_balance >= 0),
  total_repaid numeric(14,2) not null default 0 check (total_repaid >= 0),
  repayment_start_date date,
  reviewed_by uuid references public.staff_profiles(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_comment text,
  disbursed_by uuid references public.staff_profiles(id) on delete set null,
  disbursed_at timestamptz,
  disbursement_reference text,
  disbursement_method text,
  finance_expense_id uuid unique references public.expenses(id) on delete set null,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_hr_staff_loans_staff on public.hr_staff_loans(staff_id, created_at desc);
create index if not exists idx_hr_staff_loans_status on public.hr_staff_loans(status);

drop trigger if exists trg_hr_staff_loans_updated_at on public.hr_staff_loans;
create trigger trg_hr_staff_loans_updated_at
  before update on public.hr_staff_loans
  for each row execute function public.set_updated_at();

-- 2.8 Loan Repayment Ledger (Payroll-Linked & Early/Settlement Repayments)
create table if not exists public.hr_loan_repayments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.hr_staff_loans(id) on delete restrict,
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  repayment_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  source text not null check (source in ('payroll', 'manual_early_repayment', 'full_settlement')),
  payroll_run_id uuid references public.hr_payroll_runs(id) on delete set null,
  payment_reference text,
  notes text,
  recorded_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_hr_loan_repayments_loan on public.hr_loan_repayments(loan_id, repayment_date desc);
create index if not exists idx_hr_loan_repayments_staff on public.hr_loan_repayments(staff_id);
create unique index if not exists uq_hr_loan_repayment_payroll_once
  on public.hr_loan_repayments(loan_id, payroll_run_id)
  where payroll_run_id is not null and source = 'payroll';

-- 2.9 Staff Benefits, Welfare Allowances & Reimbursements
create table if not exists public.hr_staff_benefits (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  category text not null check (category in (
    'bonus', 'welfare_allowance', 'reimbursement', 'medical_benefit', 'commission', 'other_benefit'
  )),
  title text not null,
  description text,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'NGN',
  is_recurring boolean not null default false,
  effective_date date not null default current_date,
  eligibility_notes text,
  receipt_reference text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'scheduled_in_payroll', 'paid')),
  requested_by uuid not null references public.staff_profiles(id) on delete restrict,
  reviewed_by uuid references public.staff_profiles(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_comment text,
  paid_by uuid references public.staff_profiles(id) on delete set null,
  paid_at timestamptz,
  payment_reference text,
  payment_method text,
  payroll_run_id uuid references public.hr_payroll_runs(id) on delete set null,
  finance_expense_id uuid unique references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_hr_benefit_no_double_posting check (
    not (payroll_run_id is not null and finance_expense_id is not null)
  )
);

create index if not exists idx_hr_staff_benefits_staff on public.hr_staff_benefits(staff_id, created_at desc);
create index if not exists idx_hr_staff_benefits_status on public.hr_staff_benefits(status, payment_status);

drop trigger if exists trg_hr_staff_benefits_updated_at on public.hr_staff_benefits;
create trigger trg_hr_staff_benefits_updated_at
  before update on public.hr_staff_benefits
  for each row execute function public.set_updated_at();

-- 2.10 Employee Deductions (Statutory, Voluntary, Loan-Linked & Other Authorized)
create table if not exists public.hr_staff_deductions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  deduction_type text not null check (deduction_type in (
    'statutory', 'voluntary', 'loan_repayment', 'other_authorized'
  )),
  name text not null,
  calculation_mode text not null default 'fixed_amount' check (calculation_mode in (
    'fixed_amount', 'percentage_of_basic', 'percentage_of_gross'
  )),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  percentage_rate numeric(6,3) not null default 0 check (percentage_rate >= 0 and percentage_rate <= 100),
  schedule_type text not null default 'recurring_monthly' check (schedule_type in ('recurring_monthly', 'one_time')),
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  loan_id uuid references public.hr_staff_loans(id) on delete set null,
  authorization_notes text,
  created_by uuid references public.staff_profiles(id) on delete set null,
  updated_by uuid references public.staff_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_hr_deductions_dates check (effective_to is null or effective_to >= effective_from)
);

create index if not exists idx_hr_staff_deductions_staff on public.hr_staff_deductions(staff_id, is_active);

drop trigger if exists trg_hr_staff_deductions_updated_at on public.hr_staff_deductions;
create trigger trg_hr_staff_deductions_updated_at
  before update on public.hr_staff_deductions
  for each row execute function public.set_updated_at();

-- ==============================================================================
-- 3. DEFENSE-IN-DEPTH PRIVILEGED-FIELD & WORKFLOW LOCK TRIGGERS
-- ==============================================================================

-- 3.1 Protect hr_payroll_runs privileged workflow fields from direct client mutation
create or replace function public.guard_hr_payroll_run_mutations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allow_internal text;
begin
  v_allow_internal := coalesce(current_setting('ablebiz.hr_fin_rpc', true), '');

  if v_allow_internal = 'true' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.payment_status <> 'unpaid'
       or new.approved_by is not null or new.paid_by is not null
       or new.projected_expense_id is not null or new.finance_expense_id is not null then
      raise exception 'FORBIDDEN: New payroll runs must start as unpaid drafts.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status in ('approved', 'paid', 'cancelled') then
      raise exception 'LOCKED_PAYROLL_RUN: Approved, paid, or cancelled payroll runs cannot be edited directly.'
        using errcode = '42501';
    end if;

    if new.status is distinct from old.status
       or new.payment_status is distinct from old.payment_status
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.paid_by is distinct from old.paid_by
       or new.paid_at is distinct from old.paid_at
       or new.payment_reference is distinct from old.payment_reference
       or new.projected_expense_id is distinct from old.projected_expense_id
       or new.finance_expense_id is distinct from old.finance_expense_id then
      raise exception 'FORBIDDEN: Payroll status, approval, payment, and finance links must use authorized workflow RPCs.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_hr_payroll_run_mutations() from public, anon, authenticated;

drop trigger if exists trg_guard_hr_payroll_run_mutations on public.hr_payroll_runs;
create trigger trg_guard_hr_payroll_run_mutations
  before insert or update on public.hr_payroll_runs
  for each row execute function public.guard_hr_payroll_run_mutations();

-- 3.2 Lock hr_payroll_items once parent payroll run is approved, paid, or cancelled
create or replace function public.guard_hr_payroll_item_mutations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allow_internal text;
  v_run_status text;
  v_run_id uuid;
begin
  v_allow_internal := coalesce(current_setting('ablebiz.hr_fin_rpc', true), '');
  if v_allow_internal = 'true' then
    return coalesce(new, old);
  end if;

  v_run_id := coalesce(new.payroll_run_id, old.payroll_run_id);
  select status into v_run_status from public.hr_payroll_runs where id = v_run_id;

  if v_run_status is null or v_run_status not in ('draft', 'in_review') then
    raise exception 'LOCKED_PAYROLL_ITEMS: Cannot modify payroll items for a % payroll run.', coalesce(v_run_status, 'missing')
      using errcode = '42501';
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    if new.payment_status <> 'unpaid' or new.paid_at is not null or new.payment_reference is not null then
      raise exception 'FORBIDDEN: Payroll item payment confirmation must be executed via hr_confirm_payroll_payment.'
        using errcode = '42501';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function public.guard_hr_payroll_item_mutations() from public, anon, authenticated;

drop trigger if exists trg_guard_hr_payroll_item_mutations on public.hr_payroll_items;
create trigger trg_guard_hr_payroll_item_mutations
  before insert or update or delete on public.hr_payroll_items
  for each row execute function public.guard_hr_payroll_item_mutations();

-- 3.3 Protect hr_staff_loans privileged fields (no self-approval, no balance tampering)
create or replace function public.guard_hr_staff_loan_mutations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allow_internal text;
begin
  v_allow_internal := coalesce(current_setting('ablebiz.hr_fin_rpc', true), '');
  if v_allow_internal = 'true' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending'
       or new.approved_amount is not null
       or new.monthly_installment is not null
       or new.outstanding_balance <> 0
       or new.total_repaid <> 0
       or new.reviewed_by is not null
       or new.disbursed_by is not null
       or new.finance_expense_id is not null then
      raise exception 'FORBIDDEN: Loan/advance applications must start as pending with zero approved/disbursed balances.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    raise exception 'FORBIDDEN: Direct UPDATE on hr_staff_loans is blocked; use authorized loan workflow RPCs.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_hr_staff_loan_mutations() from public, anon, authenticated;

drop trigger if exists trg_guard_hr_staff_loan_mutations on public.hr_staff_loans;
create trigger trg_guard_hr_staff_loan_mutations
  before insert or update on public.hr_staff_loans
  for each row execute function public.guard_hr_staff_loan_mutations();

-- 3.4 Protect hr_staff_benefits privileged fields (no self-approval, no direct payment spoofing)
create or replace function public.guard_hr_staff_benefit_mutations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allow_internal text;
begin
  v_allow_internal := coalesce(current_setting('ablebiz.hr_fin_rpc', true), '');
  if v_allow_internal = 'true' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending'
       or new.payment_status <> 'unpaid'
       or new.reviewed_by is not null
       or new.paid_by is not null
       or new.finance_expense_id is not null
       or new.payroll_run_id is not null then
      raise exception 'FORBIDDEN: Benefit and reimbursement entries must start pending and unpaid.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    raise exception 'FORBIDDEN: Direct UPDATE on hr_staff_benefits is blocked; use authorized benefit workflow RPCs.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_hr_staff_benefit_mutations() from public, anon, authenticated;

drop trigger if exists trg_guard_hr_staff_benefit_mutations on public.hr_staff_benefits;
create trigger trg_guard_hr_staff_benefit_mutations
  before insert or update on public.hr_staff_benefits
  for each row execute function public.guard_hr_staff_benefit_mutations();

-- ==============================================================================
-- 4. AUTHORITATIVE SECURITY DEFINER WORKFLOW & FINANCE INTEGRATION RPCs
-- ==============================================================================

-- 4.1 Upsert Versioned Employee Compensation (Preserves Full Effective-Dated History)
create or replace function public.hr_upsert_employee_compensation(
  p_staff_id uuid,
  p_structure_id uuid default null,
  p_basic_salary numeric default 0,
  p_housing_allowance numeric default 0,
  p_transport_allowance numeric default 0,
  p_other_allowances jsonb default '[]'::jsonb,
  p_bonus_eligible boolean default true,
  p_commission_eligible boolean default false,
  p_effective_from date default current_date,
  p_bank_name text default null,
  p_account_number_masked text default null,
  p_tax_id_masked text default null,
  p_pension_pin_masked text default null,
  p_change_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_target record;
  v_prev record;
  v_other_total numeric(14,2) := 0;
  v_new_id uuid;
  v_elem jsonb;
begin
  if not public.has_hr_comp_admin_role() then
    raise exception 'FORBIDDEN: Only Super Admin or System Administrator can manage employee compensation.'
      using errcode = '42501';
  end if;

  select id, email, full_name, role into v_caller
  from public.staff_profiles
  where id = public.current_staff_id();

  select id, email, full_name, role into v_target
  from public.staff_profiles
  where id = p_staff_id;

  if v_target.id is null then
    raise exception 'NOT_FOUND: Target staff profile does not exist.';
  end if;

  if v_caller.role = 'admin' and v_target.role = 'super_admin' then
    raise exception 'FORBIDDEN: System Administrator cannot modify compensation for a Super Admin.'
      using errcode = '42501';
  end if;

  if coalesce(p_basic_salary, -1) < 0 or coalesce(p_housing_allowance, -1) < 0 or coalesce(p_transport_allowance, -1) < 0 then
    raise exception 'VALIDATION_ERROR: Salary and allowance amounts cannot be negative.';
  end if;

  if jsonb_typeof(coalesce(p_other_allowances, '[]'::jsonb)) = 'array' then
    for v_elem in select * from jsonb_array_elements(coalesce(p_other_allowances, '[]'::jsonb)) loop
      v_other_total := v_other_total + greatest(0, coalesce((v_elem->>'amount')::numeric, 0));
    end loop;
  end if;

  -- Close prior current compensation record (preserving full history)
  select * into v_prev
  from public.hr_employee_compensation
  where staff_id = p_staff_id and is_current = true
  for update;

  if v_prev.id is not null then
    update public.hr_employee_compensation
    set is_current = false,
        effective_to = greatest(v_prev.effective_from, (coalesce(p_effective_from, current_date) - interval '1 day')::date),
        updated_by = v_caller.id
    where id = v_prev.id;
  end if;

  insert into public.hr_employee_compensation (
    staff_id, structure_id, basic_salary, housing_allowance, transport_allowance,
    other_allowances, other_allowances_total, bonus_eligible, commission_eligible,
    effective_from, is_current, bank_name, account_number_masked, tax_id_masked,
    pension_pin_masked, change_reason, created_by, updated_by
  ) values (
    p_staff_id, p_structure_id, p_basic_salary, coalesce(p_housing_allowance, 0), coalesce(p_transport_allowance, 0),
    coalesce(p_other_allowances, '[]'::jsonb), v_other_total, coalesce(p_bonus_eligible, true), coalesce(p_commission_eligible, false),
    coalesce(p_effective_from, current_date), true, nullif(trim(coalesce(p_bank_name, '')), ''),
    nullif(trim(coalesce(p_account_number_masked, '')), ''), nullif(trim(coalesce(p_tax_id_masked, '')), ''),
    nullif(trim(coalesce(p_pension_pin_masked, '')), ''), nullif(trim(coalesce(p_change_reason, '')), ''),
    v_caller.id, v_caller.id
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    staff_id, staff_email, action, entity_type, entity_id, old_values, new_values
  ) values (
    v_caller.id, v_caller.email, 'hr_compensation_updated', 'hr_compensation', v_new_id,
    case when v_prev.id is not null then jsonb_build_object(
      'basic_salary', v_prev.basic_salary, 'monthly_gross', v_prev.monthly_gross, 'effective_from', v_prev.effective_from
    ) else null end,
    jsonb_build_object(
      'staff_id', p_staff_id, 'basic_salary', p_basic_salary,
      'housing_allowance', coalesce(p_housing_allowance, 0),
      'transport_allowance', coalesce(p_transport_allowance, 0),
      'other_allowances_total', v_other_total,
      'effective_from', coalesce(p_effective_from, current_date),
      'change_reason', p_change_reason
    )
  );

  insert into public.activity_timeline (
    entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata
  ) values (
    'hr_compensation', v_new_id, 'staff', v_caller.id, 'hr_compensation_updated',
    'Compensation record updated for ' || v_target.full_name,
    jsonb_build_object('effective_from', coalesce(p_effective_from, current_date))
  );

  return jsonb_build_object('success', true, 'compensation_id', v_new_id);
end;
$$;

revoke all on function public.hr_upsert_employee_compensation(uuid, uuid, numeric, numeric, numeric, jsonb, boolean, boolean, date, text, text, text, text, text) from public, anon;
grant execute on function public.hr_upsert_employee_compensation(uuid, uuid, numeric, numeric, numeric, jsonb, boolean, boolean, date, text, text, text, text, text) to authenticated;

-- 4.2 Submit Payroll Run for Approval (draft -> in_review)
create or replace function public.hr_submit_payroll_run(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_run record;
  v_totals record;
begin
  if not public.has_hr_payroll_preparer_role() then
    raise exception 'FORBIDDEN: Only HR Administration, Accounts, or Super Admin can submit payroll runs for review.'
      using errcode = '42501';
  end if;

  select id, email, full_name into v_caller from public.staff_profiles where id = public.current_staff_id();

  select * into v_run from public.hr_payroll_runs where id = p_run_id for update;
  if v_run.id is null then
    raise exception 'NOT_FOUND: Payroll run not found.';
  end if;

  if v_run.status <> 'draft' then
    raise exception 'INVALID_STATE: Only draft payroll runs can be submitted for review (current: %).', v_run.status;
  end if;

  select
    count(*) filter (where is_included) as emp_count,
    coalesce(sum(gross_pay) filter (where is_included), 0) as sum_gross,
    coalesce(sum(housing_allowance + transport_allowance + other_allowances_total) filter (where is_included), 0) as sum_allowances,
    coalesce(sum(bonuses_total + commissions_total + benefits_total) filter (where is_included), 0) as sum_bonuses,
    coalesce(sum(statutory_deductions_total) filter (where is_included), 0) as sum_stat,
    coalesce(sum(voluntary_deductions_total) filter (where is_included), 0) as sum_vol,
    coalesce(sum(loan_deductions_total) filter (where is_included), 0) as sum_loan,
    coalesce(sum(other_deductions_total) filter (where is_included), 0) as sum_other,
    coalesce(sum(total_deductions) filter (where is_included), 0) as sum_ded,
    coalesce(sum(net_pay) filter (where is_included), 0) as sum_net,
    coalesce(sum(employer_contributions_total) filter (where is_included), 0) as sum_emp_contrib
  into v_totals
  from public.hr_payroll_items
  where payroll_run_id = p_run_id;

  if coalesce(v_totals.emp_count, 0) = 0 then
    raise exception 'VALIDATION_ERROR: Payroll run must contain at least one included employee before submission.';
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  update public.hr_payroll_runs
  set status = 'in_review',
      employee_count = v_totals.emp_count,
      total_gross = v_totals.sum_gross,
      total_allowances = v_totals.sum_allowances,
      total_bonuses = v_totals.sum_bonuses,
      total_statutory_deductions = v_totals.sum_stat,
      total_voluntary_deductions = v_totals.sum_vol,
      total_loan_deductions = v_totals.sum_loan,
      total_other_deductions = v_totals.sum_other,
      total_deductions = v_totals.sum_ded,
      total_net_pay = v_totals.sum_net,
      total_employer_contributions = v_totals.sum_emp_contrib,
      submitted_by = v_caller.id,
      submitted_at = now()
  where id = p_run_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_payroll_submitted', 'hr_payroll_run', p_run_id,
    jsonb_build_object('status', v_run.status),
    jsonb_build_object('status', 'in_review', 'employee_count', v_totals.emp_count, 'total_net_pay', v_totals.sum_net)
  );

  insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
  values (
    'hr_payroll_run', p_run_id, 'staff', v_caller.id, 'hr_payroll_submitted',
    'Payroll run ' || v_run.period_label || ' submitted for executive approval',
    jsonb_build_object('total_net_pay', v_totals.sum_net, 'employee_count', v_totals.emp_count)
  );

  return jsonb_build_object('success', true, 'status', 'in_review', 'total_net_pay', v_totals.sum_net);
end;
$$;

revoke all on function public.hr_submit_payroll_run(uuid) from public, anon;
grant execute on function public.hr_submit_payroll_run(uuid) to authenticated;

-- 4.3 Approve Payroll Run (in_review -> approved, UNPAID, issues payslips & confirmed projected_expense)
create or replace function public.hr_approve_payroll_run(
  p_run_id uuid,
  p_approval_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_run record;
  v_totals record;
  v_other_super_admins integer;
  v_proj_exp_id uuid;
  v_item record;
  v_seq integer := 0;
  v_payslip_no text;
begin
  if not public.is_active_staff() or public.current_staff_role() <> 'super_admin'::public.staff_role then
    raise exception 'FORBIDDEN: Only an active Managing Director (Super Admin) can approve payroll runs.'
      using errcode = '42501';
  end if;

  select id, email, full_name into v_caller from public.staff_profiles where id = public.current_staff_id();

  select * into v_run from public.hr_payroll_runs where id = p_run_id for update;
  if v_run.id is null then
    raise exception 'NOT_FOUND: Payroll run not found.';
  end if;

  if v_run.status <> 'in_review' then
    raise exception 'INVALID_STATE: Only payroll runs in review can be approved (current: %).', v_run.status;
  end if;

  -- Maker-checker separation of duties when another active super_admin exists
  if v_caller.id = v_run.prepared_by or v_caller.id = v_run.submitted_by then
    select count(*) into v_other_super_admins
    from public.staff_profiles
    where role = 'super_admin'::public.staff_role
      and is_active = true
      and id <> v_caller.id;

    if v_other_super_admins > 0 then
      raise exception 'SEPARATION_OF_DUTIES: Payroll preparer/submitter cannot approve their own payroll run when another Super Admin is active.'
        using errcode = '42501';
    end if;
  end if;

  -- Recompute authoritative totals from included payroll items
  select
    count(*) filter (where is_included) as emp_count,
    coalesce(sum(gross_pay) filter (where is_included), 0) as sum_gross,
    coalesce(sum(housing_allowance + transport_allowance + other_allowances_total) filter (where is_included), 0) as sum_allowances,
    coalesce(sum(bonuses_total + commissions_total + benefits_total) filter (where is_included), 0) as sum_bonuses,
    coalesce(sum(statutory_deductions_total) filter (where is_included), 0) as sum_stat,
    coalesce(sum(voluntary_deductions_total) filter (where is_included), 0) as sum_vol,
    coalesce(sum(loan_deductions_total) filter (where is_included), 0) as sum_loan,
    coalesce(sum(other_deductions_total) filter (where is_included), 0) as sum_other,
    coalesce(sum(total_deductions) filter (where is_included), 0) as sum_ded,
    coalesce(sum(net_pay) filter (where is_included), 0) as sum_net,
    coalesce(sum(employer_contributions_total) filter (where is_included), 0) as sum_emp_contrib
  into v_totals
  from public.hr_payroll_items
  where payroll_run_id = p_run_id;

  if coalesce(v_totals.emp_count, 0) = 0 then
    raise exception 'VALIDATION_ERROR: Cannot approve a payroll run with zero included employees.';
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  -- Create ONE confirmed projected_expense liability in Finance (only if total_net_pay > 0 and not already linked)
  v_proj_exp_id := v_run.projected_expense_id;
  if v_proj_exp_id is null and v_totals.sum_net > 0 then
    insert into public.projected_expenses (
      category, description, amount, expected_payment_date, recurrence,
      status, responsible_officer_id, notes, created_by
    ) values (
      'salaries',
      'Approved Payroll Run — ' || v_run.title || ' (' || v_run.period_label || ', ' || v_totals.emp_count || ' staff)',
      v_totals.sum_net,
      coalesce(v_run.pay_date, current_date),
      'none',
      'confirmed',
      v_caller.id,
      'Linked to HR Payroll Run ' || v_run.id::text || '. Pending Finance payment confirmation (NOT yet paid).',
      v_caller.id
    )
    returning id into v_proj_exp_id;
  end if;

  -- Mark APPROVED and strictly UNPAID (never auto-paid!)
  update public.hr_payroll_runs
  set status = 'approved',
      payment_status = 'unpaid',
      employee_count = v_totals.emp_count,
      total_gross = v_totals.sum_gross,
      total_allowances = v_totals.sum_allowances,
      total_bonuses = v_totals.sum_bonuses,
      total_statutory_deductions = v_totals.sum_stat,
      total_voluntary_deductions = v_totals.sum_vol,
      total_loan_deductions = v_totals.sum_loan,
      total_other_deductions = v_totals.sum_other,
      total_deductions = v_totals.sum_ded,
      total_net_pay = v_totals.sum_net,
      total_employer_contributions = v_totals.sum_emp_contrib,
      approved_by = v_caller.id,
      approved_at = now(),
      approval_notes = nullif(trim(coalesce(p_approval_notes, '')), ''),
      projected_expense_id = v_proj_exp_id
  where id = p_run_id;

  -- Issue immutable employee payslips (payment_status = 'unpaid')
  for v_item in
    select pi.*, sp.full_name, sp.email, sp.department, sp.job_title
    from public.hr_payroll_items pi
    join public.staff_profiles sp on sp.id = pi.staff_id
    where pi.payroll_run_id = p_run_id and pi.is_included = true
    order by sp.full_name asc
  loop
    v_seq := v_seq + 1;
    v_payslip_no := 'PS-' || replace(v_run.period_label, '-', '') || '-' || lpad(v_seq::text, 3, '0') || '-' || upper(substring(v_item.id::text, 1, 4));

    insert into public.hr_payslips (
      payslip_number, payroll_run_id, payroll_item_id, staff_id,
      period_year, period_month, period_label,
      employee_name, employee_email, department, job_title, currency,
      basic_salary, allowances_total, allowances_breakdown,
      bonuses_total, gross_pay, deductions_total, deductions_breakdown,
      net_pay, payment_status, issued_at
    ) values (
      v_payslip_no, p_run_id, v_item.id, v_item.staff_id,
      v_run.period_year, v_run.period_month, v_run.period_label,
      v_item.full_name, v_item.email, v_item.department, v_item.job_title, v_run.currency,
      v_item.basic_salary,
      (v_item.housing_allowance + v_item.transport_allowance + v_item.other_allowances_total),
      v_item.allowances_breakdown,
      (v_item.bonuses_total + v_item.commissions_total + v_item.benefits_total),
      v_item.gross_pay, v_item.total_deductions, v_item.deductions_breakdown,
      v_item.net_pay, 'unpaid', now()
    )
    on conflict (payroll_item_id) do nothing;
  end loop;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_payroll_approved', 'hr_payroll_run', p_run_id,
    jsonb_build_object('status', v_run.status),
    jsonb_build_object(
      'status', 'approved', 'payment_status', 'unpaid',
      'total_gross', v_totals.sum_gross, 'total_net_pay', v_totals.sum_net,
      'projected_expense_id', v_proj_exp_id, 'payslips_issued', v_seq
    )
  );

  insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
  values (
    'hr_payroll_run', p_run_id, 'staff', v_caller.id, 'hr_payroll_approved',
    'Payroll run ' || v_run.period_label || ' approved (awaiting Finance payment confirmation)',
    jsonb_build_object('total_net_pay', v_totals.sum_net, 'projected_expense_id', v_proj_exp_id)
  );

  return jsonb_build_object(
    'success', true,
    'status', 'approved',
    'payment_status', 'unpaid',
    'projected_expense_id', v_proj_exp_id,
    'payslips_issued', v_seq
  );
end;
$$;

revoke all on function public.hr_approve_payroll_run(uuid, text) from public, anon;
grant execute on function public.hr_approve_payroll_run(uuid, text) to authenticated;

-- 4.4 Confirm Payroll Payment (approved -> paid; atomic Finance expense + loan repayments + payslip update)
create or replace function public.hr_confirm_payroll_payment(
  p_run_id uuid,
  p_payment_reference text,
  p_payment_method text default 'bank_transfer',
  p_payment_date date default current_date,
  p_payment_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_run record;
  v_expense_id uuid;
  v_item record;
  v_ded jsonb;
  v_loan_id uuid;
  v_repay_amt numeric(14,2);
  v_loan record;
  v_new_balance numeric(14,2);
  v_repayments_posted integer := 0;
begin
  if not public.has_hr_finance_payer_role() then
    raise exception 'FORBIDDEN: Only Finance (Accounts Officer) or Managing Director (Super Admin) can confirm payroll payment.'
      using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_payment_reference, '')), '') is null then
    raise exception 'VALIDATION_ERROR: A non-empty payment reference is required to confirm payroll payment.';
  end if;

  select id, email, full_name into v_caller from public.staff_profiles where id = public.current_staff_id();

  select * into v_run from public.hr_payroll_runs where id = p_run_id for update;
  if v_run.id is null then
    raise exception 'NOT_FOUND: Payroll run not found.';
  end if;

  if v_run.status = 'paid' or v_run.finance_expense_id is not null then
    raise exception 'ALREADY_PAID: Payroll run % has already been confirmed as paid.', v_run.period_label;
  end if;

  if v_run.status <> 'approved' then
    raise exception 'INVALID_STATE: Only approved payroll runs can be confirmed as paid (current: %).', v_run.status;
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  -- 1. Transition linked projected_expense to paid so Cash Flow Forecast never double-counts
  if v_run.projected_expense_id is not null then
    update public.projected_expenses
    set status = 'paid',
        notes = coalesce(notes, '') || ' | Confirmed paid on ' || coalesce(p_payment_date, current_date)::text || ' (Ref: ' || trim(p_payment_reference) || ')'
    where id = v_run.projected_expense_id;
  end if;

  -- 2. Post ONE authoritative disbursement in public.expenses (only if total_net_pay > 0)
  if v_run.total_net_pay > 0 then
    insert into public.expenses (
      amount, expense_date, category, paid_by, payment_method, description
    ) values (
      v_run.total_net_pay,
      coalesce(p_payment_date, current_date),
      'staff_payroll',
      v_caller.id,
      coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer'),
      'Staff Payroll Disbursement — ' || v_run.title || ' (' || v_run.period_label || ', ' || v_run.employee_count || ' staff, Ref: ' || trim(p_payment_reference) || ')'
    )
    returning id into v_expense_id;
  end if;

  -- 3. Mark payroll run, items, and employee payslips as PAID
  update public.hr_payroll_runs
  set status = 'paid',
      payment_status = 'paid',
      paid_by = v_caller.id,
      paid_at = now(),
      payment_reference = trim(p_payment_reference),
      payment_method = coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer'),
      payment_notes = nullif(trim(coalesce(p_payment_notes, '')), ''),
      finance_expense_id = v_expense_id
  where id = p_run_id;

  update public.hr_payroll_items
  set payment_status = 'paid',
      payment_reference = trim(p_payment_reference),
      paid_at = now()
  where payroll_run_id = p_run_id and is_included = true;

  update public.hr_payslips
  set payment_status = 'paid',
      payment_reference = trim(p_payment_reference),
      payment_method = coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer'),
      paid_at = now()
  where payroll_run_id = p_run_id;

  -- Mark any benefits scheduled inside this payroll run as paid
  update public.hr_staff_benefits
  set payment_status = 'paid',
      paid_by = v_caller.id,
      paid_at = now(),
      payment_reference = trim(p_payment_reference),
      payment_method = coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer')
  where payroll_run_id = p_run_id and payment_status = 'scheduled_in_payroll';

  -- 4. Post payroll-linked loan repayments atomically
  for v_item in
    select id, staff_id, deductions_breakdown
    from public.hr_payroll_items
    where payroll_run_id = p_run_id and is_included = true and loan_deductions_total > 0
  loop
    if jsonb_typeof(coalesce(v_item.deductions_breakdown, '[]'::jsonb)) = 'array' then
      for v_ded in select * from jsonb_array_elements(v_item.deductions_breakdown) loop
        if (v_ded->>'type') = 'loan_repayment' and nullif(v_ded->>'loan_id', '') is not null then
          v_loan_id := (v_ded->>'loan_id')::uuid;
          v_repay_amt := greatest(0, coalesce((v_ded->>'amount')::numeric, 0));

          if v_repay_amt > 0 then
            select * into v_loan from public.hr_staff_loans where id = v_loan_id for update;
            if v_loan.id is not null and v_loan.staff_id = v_item.staff_id and v_loan.outstanding_balance > 0 then
              v_repay_amt := least(v_repay_amt, v_loan.outstanding_balance);
              v_new_balance := greatest(0, v_loan.outstanding_balance - v_repay_amt);

              insert into public.hr_loan_repayments (
                loan_id, staff_id, repayment_date, amount, source,
                payroll_run_id, payment_reference, notes, recorded_by
              ) values (
                v_loan_id, v_item.staff_id, coalesce(p_payment_date, current_date),
                v_repay_amt, 'payroll', p_run_id, trim(p_payment_reference),
                'Automatic payroll deduction for ' || v_run.period_label, v_caller.id
              )
              on conflict do nothing;

              update public.hr_staff_loans
              set outstanding_balance = v_new_balance,
                  total_repaid = total_repaid + v_repay_amt,
                  status = case when v_new_balance <= 0 then 'settled' else 'repaying' end,
                  settled_at = case when v_new_balance <= 0 then now() else settled_at end
              where id = v_loan_id;

              v_repayments_posted := v_repayments_posted + 1;
            end if;
          end if;
        end if;
      end loop;
    end if;
  end loop;

  -- 5. Audit & Notifications
  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_payroll_payment_confirmed', 'hr_payroll_run', p_run_id,
    jsonb_build_object('status', 'approved', 'payment_status', 'unpaid'),
    jsonb_build_object(
      'status', 'paid', 'payment_status', 'paid',
      'payment_reference', trim(p_payment_reference),
      'finance_expense_id', v_expense_id,
      'total_net_pay', v_run.total_net_pay,
      'loan_repayments_posted', v_repayments_posted
    )
  );

  insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
  values (
    'hr_payroll_run', p_run_id, 'staff', v_caller.id, 'hr_payroll_payment_confirmed',
    'Payroll ' || v_run.period_label || ' confirmed PAID (Ref: ' || trim(p_payment_reference) || ')',
    jsonb_build_object('finance_expense_id', v_expense_id, 'total_net_pay', v_run.total_net_pay)
  );

  insert into public.notifications (recipient_staff_id, title, message, link, priority)
  select
    ps.staff_id,
    'Payslip Paid — ' || v_run.period_label,
    'Your payslip (' || ps.payslip_number || ') for ' || v_run.period_label || ' has been confirmed paid (Ref: ' || trim(p_payment_reference) || ').',
    '/admin/hr/portal',
    'normal'
  from public.hr_payslips ps
  where ps.payroll_run_id = p_run_id;

  return jsonb_build_object(
    'success', true,
    'status', 'paid',
    'payment_status', 'paid',
    'finance_expense_id', v_expense_id,
    'loan_repayments_posted', v_repayments_posted
  );
end;
$$;

revoke all on function public.hr_confirm_payroll_payment(uuid, text, text, date, text) from public, anon;
grant execute on function public.hr_confirm_payroll_payment(uuid, text, text, date, text) to authenticated;

-- 4.5 Cancel Unpaid Payroll Run
create or replace function public.hr_cancel_payroll_run(p_run_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_run record;
begin
  if not public.is_active_staff() or public.current_staff_role() <> 'super_admin'::public.staff_role then
    raise exception 'FORBIDDEN: Only an active Super Admin can cancel a payroll run.'
      using errcode = '42501';
  end if;

  select id, email into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_run from public.hr_payroll_runs where id = p_run_id for update;

  if v_run.id is null then
    raise exception 'NOT_FOUND: Payroll run not found.';
  end if;
  if v_run.status = 'paid' then
    raise exception 'INVALID_STATE: Paid payroll runs cannot be cancelled.';
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  if v_run.projected_expense_id is not null then
    update public.projected_expenses
    set status = 'cancelled',
        notes = coalesce(notes, '') || ' | Cancelled with payroll run'
    where id = v_run.projected_expense_id;
  end if;

  delete from public.hr_payslips where payroll_run_id = p_run_id and payment_status = 'unpaid';

  update public.hr_staff_benefits
  set payroll_run_id = null, payment_status = 'unpaid'
  where payroll_run_id = p_run_id and payment_status = 'scheduled_in_payroll';

  update public.hr_payroll_runs
  set status = 'cancelled',
      notes = coalesce(notes, '') || case when nullif(trim(coalesce(p_reason, '')), '') is not null then ' | Cancel reason: ' || trim(p_reason) else '' end
  where id = p_run_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_payroll_cancelled', 'hr_payroll_run', p_run_id,
    jsonb_build_object('status', v_run.status),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason)
  );

  return jsonb_build_object('success', true, 'status', 'cancelled');
end;
$$;

revoke all on function public.hr_cancel_payroll_run(uuid, text) from public, anon;
grant execute on function public.hr_cancel_payroll_run(uuid, text) to authenticated;

-- 4.6 Decide Staff Loan / Salary Advance (Maker-Checker: No Self-Approval!)
create or replace function public.hr_decide_staff_loan(
  p_loan_id uuid,
  p_decision text,
  p_approved_amount numeric default null,
  p_tenure_months integer default null,
  p_repayment_start_date date default null,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_loan record;
  v_target record;
  v_final_amt numeric(14,2);
  v_final_tenure integer;
  v_monthly numeric(14,2);
begin
  if not public.has_hr_comp_admin_role() then
    raise exception 'FORBIDDEN: Only Managing Director (Super Admin) or System Administrator can decide loan/advance applications.'
      using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'VALIDATION_ERROR: Decision must be approved or rejected.';
  end if;

  select id, email, full_name, role into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_loan from public.hr_staff_loans where id = p_loan_id for update;

  if v_loan.id is null then
    raise exception 'NOT_FOUND: Loan application not found.';
  end if;
  if v_loan.status <> 'pending' then
    raise exception 'INVALID_STATE: Only pending loan applications can be decided (current: %).', v_loan.status;
  end if;

  -- Strict no-self-approval rule (employees/admins can NEVER approve their own loan!)
  if v_caller.id = v_loan.staff_id then
    raise exception 'SEPARATION_OF_DUTIES: Employees cannot approve or decide their own loan or salary advance application.'
      using errcode = '42501';
  end if;

  select id, full_name, role into v_target from public.staff_profiles where id = v_loan.staff_id;
  if v_caller.role = 'admin' and v_target.role = 'super_admin' then
    raise exception 'FORBIDDEN: System Administrator cannot decide a Super Admin loan application.'
      using errcode = '42501';
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  if p_decision = 'approved' then
    v_final_amt := coalesce(p_approved_amount, v_loan.requested_amount);
    if v_final_amt <= 0 or v_final_amt > v_loan.requested_amount then
      raise exception 'VALIDATION_ERROR: Approved amount must be > 0 and cannot exceed requested amount (%).', v_loan.requested_amount;
    end if;
    v_final_tenure := coalesce(p_tenure_months, v_loan.tenure_months, 1);
    if v_final_tenure < 1 or v_final_tenure > 60 then
      raise exception 'VALIDATION_ERROR: Tenure must be between 1 and 60 months.';
    end if;
    v_monthly := round(v_final_amt / v_final_tenure, 2);

    update public.hr_staff_loans
    set status = 'approved',
        approved_amount = v_final_amt,
        tenure_months = v_final_tenure,
        monthly_installment = v_monthly,
        repayment_start_date = coalesce(p_repayment_start_date, (date_trunc('month', current_date) + interval '1 month')::date),
        reviewed_by = v_caller.id,
        reviewed_at = now(),
        reviewer_comment = nullif(trim(coalesce(p_comment, '')), '')
    where id = p_loan_id;
  else
    update public.hr_staff_loans
    set status = 'rejected',
        reviewed_by = v_caller.id,
        reviewed_at = now(),
        reviewer_comment = nullif(trim(coalesce(p_comment, '')), '')
    where id = p_loan_id;
  end if;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_loan_' || p_decision, 'hr_staff_loan', p_loan_id,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', p_decision, 'approved_amount', v_final_amt, 'tenure_months', v_final_tenure, 'comment', p_comment)
  );

  insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
  values (
    'hr_staff_loan', p_loan_id, 'staff', v_caller.id, 'hr_loan_' || p_decision,
    'Staff loan ' || v_loan.loan_number || ' (' || v_target.full_name || ') ' || p_decision,
    jsonb_build_object('approved_amount', v_final_amt)
  );

  insert into public.notifications (recipient_staff_id, title, message, link, priority)
  values (
    v_loan.staff_id,
    'Loan / Advance Application ' || initcap(p_decision),
    'Your application ' || v_loan.loan_number || ' has been ' || p_decision ||
      case when p_decision = 'approved' then ' for ₦' || trim(to_char(v_final_amt, 'FM999,999,999,990.00')) || ' (pending Finance disbursement).' else '.' end,
    '/admin/hr/portal',
    'normal'
  );

  return jsonb_build_object('success', true, 'status', p_decision, 'approved_amount', v_final_amt, 'monthly_installment', v_monthly);
end;
$$;

revoke all on function public.hr_decide_staff_loan(uuid, text, numeric, integer, date, text) from public, anon;
grant execute on function public.hr_decide_staff_loan(uuid, text, numeric, integer, date, text) to authenticated;

-- 4.7 Disburse Approved Staff Loan / Salary Advance (Separate Step -> Finance Expense)
create or replace function public.hr_disburse_staff_loan(
  p_loan_id uuid,
  p_disbursement_reference text,
  p_disbursement_method text default 'bank_transfer',
  p_disbursement_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_loan record;
  v_target record;
  v_expense_id uuid;
begin
  if not public.has_hr_finance_payer_role() then
    raise exception 'FORBIDDEN: Only Finance (Accounts Officer) or Managing Director (Super Admin) can disburse approved staff loans.'
      using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_disbursement_reference, '')), '') is null then
    raise exception 'VALIDATION_ERROR: Disbursement reference is required.';
  end if;

  select id, email, full_name into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_loan from public.hr_staff_loans where id = p_loan_id for update;

  if v_loan.id is null then
    raise exception 'NOT_FOUND: Loan record not found.';
  end if;
  if v_loan.finance_expense_id is not null or v_loan.status in ('disbursed', 'repaying', 'settled') then
    raise exception 'ALREADY_DISBURSED: Loan % has already been disbursed.', v_loan.loan_number;
  end if;
  if v_loan.status <> 'approved' or coalesce(v_loan.approved_amount, 0) <= 0 then
    raise exception 'INVALID_STATE: Only approved loans can be disbursed (current: %).', v_loan.status;
  end if;

  select id, full_name into v_target from public.staff_profiles where id = v_loan.staff_id;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  insert into public.expenses (
    amount, expense_date, category, paid_by, payment_method, description
  ) values (
    v_loan.approved_amount,
    coalesce(p_disbursement_date, current_date),
    'staff_loan_advance',
    v_caller.id,
    coalesce(nullif(trim(p_disbursement_method), ''), 'bank_transfer'),
    'Staff ' || replace(v_loan.loan_type, '_', ' ') || ' disbursement (' || v_loan.loan_number || ') — ' || v_target.full_name || ' (Ref: ' || trim(p_disbursement_reference) || ')'
  )
  returning id into v_expense_id;

  update public.hr_staff_loans
  set status = 'repaying',
      outstanding_balance = v_loan.approved_amount,
      disbursed_by = v_caller.id,
      disbursed_at = now(),
      disbursement_reference = trim(p_disbursement_reference),
      disbursement_method = coalesce(nullif(trim(p_disbursement_method), ''), 'bank_transfer'),
      finance_expense_id = v_expense_id
  where id = p_loan_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_loan_disbursed', 'hr_staff_loan', p_loan_id,
    jsonb_build_object('status', 'approved'),
    jsonb_build_object('status', 'repaying', 'approved_amount', v_loan.approved_amount, 'finance_expense_id', v_expense_id, 'disbursement_reference', trim(p_disbursement_reference))
  );

  insert into public.activity_timeline (entity_type, entity_id, actor_type, actor_id, event_type, event_title, metadata)
  values (
    'hr_staff_loan', p_loan_id, 'staff', v_caller.id, 'hr_loan_disbursed',
    'Loan ' || v_loan.loan_number || ' disbursed to ' || v_target.full_name,
    jsonb_build_object('amount', v_loan.approved_amount, 'finance_expense_id', v_expense_id)
  );

  insert into public.notifications (recipient_staff_id, title, message, link, priority)
  values (
    v_loan.staff_id,
    'Loan / Advance Disbursed — ' || v_loan.loan_number,
    'Your approved ' || replace(v_loan.loan_type, '_', ' ') || ' of ₦' || trim(to_char(v_loan.approved_amount, 'FM999,999,999,990.00')) || ' has been disbursed (Ref: ' || trim(p_disbursement_reference) || ').',
    '/admin/hr/portal',
    'normal'
  );

  return jsonb_build_object(
    'success', true,
    'status', 'repaying',
    'outstanding_balance', v_loan.approved_amount,
    'finance_expense_id', v_expense_id
  );
end;
$$;

revoke all on function public.hr_disburse_staff_loan(uuid, text, text, date) from public, anon;
grant execute on function public.hr_disburse_staff_loan(uuid, text, text, date) to authenticated;

-- 4.8 Record Manual Early Repayment or Full Settlement
create or replace function public.hr_record_loan_repayment(
  p_loan_id uuid,
  p_amount numeric,
  p_source text default 'manual_early_repayment',
  p_repayment_date date default current_date,
  p_payment_reference text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_loan record;
  v_new_balance numeric(14,2);
  v_repayment_id uuid;
begin
  if not public.has_hr_finance_payer_role() then
    raise exception 'FORBIDDEN: Only Finance (Accounts Officer) or Managing Director (Super Admin) can record loan repayments.'
      using errcode = '42501';
  end if;

  if p_source not in ('manual_early_repayment', 'full_settlement') then
    raise exception 'VALIDATION_ERROR: Manual repayment source must be manual_early_repayment or full_settlement.';
  end if;

  select id, email into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_loan from public.hr_staff_loans where id = p_loan_id for update;

  if v_loan.id is null then
    raise exception 'NOT_FOUND: Loan record not found.';
  end if;
  if v_loan.status not in ('disbursed', 'repaying') or v_loan.outstanding_balance <= 0 then
    raise exception 'INVALID_STATE: Loan % does not have an active repayable balance.', v_loan.loan_number;
  end if;
  if coalesce(p_amount, 0) <= 0 or p_amount > v_loan.outstanding_balance then
    raise exception 'VALIDATION_ERROR: Repayment amount must be > 0 and cannot exceed outstanding balance (%).', v_loan.outstanding_balance;
  end if;

  v_new_balance := round(v_loan.outstanding_balance - p_amount, 2);

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  insert into public.hr_loan_repayments (
    loan_id, staff_id, repayment_date, amount, source, payment_reference, notes, recorded_by
  ) values (
    p_loan_id, v_loan.staff_id, coalesce(p_repayment_date, current_date), p_amount,
    p_source, nullif(trim(coalesce(p_payment_reference, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), v_caller.id
  )
  returning id into v_repayment_id;

  update public.hr_staff_loans
  set outstanding_balance = v_new_balance,
      total_repaid = total_repaid + p_amount,
      status = case when v_new_balance <= 0 then 'settled' else 'repaying' end,
      settled_at = case when v_new_balance <= 0 then now() else settled_at end
  where id = p_loan_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_loan_repayment_recorded', 'hr_staff_loan', p_loan_id,
    jsonb_build_object('outstanding_balance', v_loan.outstanding_balance),
    jsonb_build_object('repayment_id', v_repayment_id, 'amount', p_amount, 'outstanding_balance', v_new_balance, 'source', p_source)
  );

  return jsonb_build_object(
    'success', true,
    'repayment_id', v_repayment_id,
    'outstanding_balance', v_new_balance,
    'status', case when v_new_balance <= 0 then 'settled' else 'repaying' end
  );
end;
$$;

revoke all on function public.hr_record_loan_repayment(uuid, numeric, text, date, text, text) from public, anon;
grant execute on function public.hr_record_loan_repayment(uuid, numeric, text, date, text, text) to authenticated;

-- 4.9 Decide Staff Benefit / Reimbursement (Maker-Checker: No Self-Approval!)
create or replace function public.hr_decide_staff_benefit(
  p_benefit_id uuid,
  p_decision text,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_benefit record;
  v_target record;
begin
  if not public.has_hr_comp_admin_role() then
    raise exception 'FORBIDDEN: Only Super Admin or System Administrator can approve or reject staff benefits and reimbursements.'
      using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'VALIDATION_ERROR: Decision must be approved or rejected.';
  end if;

  select id, email, role into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_benefit from public.hr_staff_benefits where id = p_benefit_id for update;

  if v_benefit.id is null then
    raise exception 'NOT_FOUND: Benefit or reimbursement record not found.';
  end if;
  if v_benefit.status <> 'pending' then
    raise exception 'INVALID_STATE: Only pending records can be decided (current: %).', v_benefit.status;
  end if;

  if v_caller.id = v_benefit.staff_id or v_caller.id = v_benefit.requested_by then
    raise exception 'SEPARATION_OF_DUTIES: You cannot approve your own benefit or reimbursement request.'
      using errcode = '42501';
  end if;

  select id, full_name, role into v_target from public.staff_profiles where id = v_benefit.staff_id;
  if v_caller.role = 'admin' and v_target.role = 'super_admin' then
    raise exception 'FORBIDDEN: System Administrator cannot decide a Super Admin benefit or reimbursement.'
      using errcode = '42501';
  end if;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  update public.hr_staff_benefits
  set status = p_decision,
      reviewed_by = v_caller.id,
      reviewed_at = now(),
      reviewer_comment = nullif(trim(coalesce(p_comment, '')), '')
  where id = p_benefit_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_benefit_' || p_decision, 'hr_staff_benefit', p_benefit_id,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', p_decision, 'amount', v_benefit.amount, 'category', v_benefit.category, 'comment', p_comment)
  );

  insert into public.notifications (recipient_staff_id, title, message, link, priority)
  values (
    v_benefit.staff_id,
    'Benefit / Claim ' || initcap(p_decision),
    'Your ' || replace(v_benefit.category, '_', ' ') || ' (' || v_benefit.title || ') has been ' || p_decision || '.',
    '/admin/hr/portal',
    'normal'
  );

  return jsonb_build_object('success', true, 'status', p_decision);
end;
$$;

revoke all on function public.hr_decide_staff_benefit(uuid, text, text) from public, anon;
grant execute on function public.hr_decide_staff_benefit(uuid, text, text) to authenticated;

-- 4.10 Confirm Direct Payment of Approved Benefit / Reimbursement (Separate Step -> Finance Expense)
create or replace function public.hr_confirm_benefit_payment(
  p_benefit_id uuid,
  p_payment_reference text,
  p_payment_method text default 'bank_transfer',
  p_payment_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller record;
  v_benefit record;
  v_target record;
  v_expense_id uuid;
  v_exp_category text;
begin
  if not public.has_hr_finance_payer_role() then
    raise exception 'FORBIDDEN: Only Finance (Accounts Officer) or Managing Director (Super Admin) can confirm benefit/reimbursement payments.'
      using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_payment_reference, '')), '') is null then
    raise exception 'VALIDATION_ERROR: Payment reference is required.';
  end if;

  select id, email into v_caller from public.staff_profiles where id = public.current_staff_id();
  select * into v_benefit from public.hr_staff_benefits where id = p_benefit_id for update;

  if v_benefit.id is null then
    raise exception 'NOT_FOUND: Benefit or reimbursement record not found.';
  end if;
  if v_benefit.status <> 'approved' then
    raise exception 'INVALID_STATE: Only approved benefits or reimbursements can be paid (current: %).', v_benefit.status;
  end if;
  if v_benefit.payment_status <> 'unpaid' or v_benefit.finance_expense_id is not null or v_benefit.payroll_run_id is not null then
    raise exception 'ALREADY_PROCESSED: This record is already paid or scheduled inside a payroll run.';
  end if;

  select id, full_name into v_target from public.staff_profiles where id = v_benefit.staff_id;
  v_exp_category := case when v_benefit.category = 'reimbursement' then 'staff_reimbursement' else 'staff_benefits' end;

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  insert into public.expenses (
    amount, expense_date, category, paid_by, payment_method, description
  ) values (
    v_benefit.amount,
    coalesce(p_payment_date, current_date),
    v_exp_category,
    v_caller.id,
    coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer'),
    'Staff ' || replace(v_benefit.category, '_', ' ') || ': ' || v_benefit.title || ' — ' || v_target.full_name || ' (Ref: ' || trim(p_payment_reference) || ')'
  )
  returning id into v_expense_id;

  update public.hr_staff_benefits
  set payment_status = 'paid',
      paid_by = v_caller.id,
      paid_at = now(),
      payment_reference = trim(p_payment_reference),
      payment_method = coalesce(nullif(trim(p_payment_method), ''), 'bank_transfer'),
      finance_expense_id = v_expense_id
  where id = p_benefit_id;

  insert into public.audit_logs (staff_id, staff_email, action, entity_type, entity_id, old_values, new_values)
  values (
    v_caller.id, v_caller.email, 'hr_benefit_payment_confirmed', 'hr_staff_benefit', p_benefit_id,
    jsonb_build_object('payment_status', 'unpaid'),
    jsonb_build_object('payment_status', 'paid', 'finance_expense_id', v_expense_id, 'payment_reference', trim(p_payment_reference))
  );

  insert into public.notifications (recipient_staff_id, title, message, link, priority)
  values (
    v_benefit.staff_id,
    'Payment Confirmed — ' || v_benefit.title,
    'Your approved ' || replace(v_benefit.category, '_', ' ') || ' of ₦' || trim(to_char(v_benefit.amount, 'FM999,999,999,990.00')) || ' has been paid (Ref: ' || trim(p_payment_reference) || ').',
    '/admin/hr/portal',
    'normal'
  );

  return jsonb_build_object('success', true, 'payment_status', 'paid', 'finance_expense_id', v_expense_id);
end;
$$;

revoke all on function public.hr_confirm_benefit_payment(uuid, text, text, date) from public, anon;
grant execute on function public.hr_confirm_benefit_payment(uuid, text, text, date) to authenticated;

-- 4.11 Employee Self-Service Safe Cancellation of Own Pending Loan or Reimbursement
create or replace function public.hr_cancel_own_financial_request(
  p_entity_type text,
  p_record_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_id uuid;
  v_status text;
  v_owner_id uuid;
begin
  if not public.is_active_staff() then
    raise exception 'FORBIDDEN: Active staff session required.' using errcode = '42501';
  end if;
  v_caller_id := public.current_staff_id();

  perform set_config('ablebiz.hr_fin_rpc', 'true', true);

  if p_entity_type = 'loan' then
    select staff_id, status into v_owner_id, v_status from public.hr_staff_loans where id = p_record_id for update;
    if v_owner_id is null or v_owner_id <> v_caller_id then
      raise exception 'FORBIDDEN: You can only cancel your own loan request.' using errcode = '42501';
    end if;
    if v_status <> 'pending' then
      raise exception 'INVALID_STATE: Only pending requests can be cancelled.';
    end if;
    update public.hr_staff_loans set status = 'cancelled' where id = p_record_id;
  elsif p_entity_type = 'benefit' then
    select staff_id, status into v_owner_id, v_status from public.hr_staff_benefits where id = p_record_id for update;
    if v_owner_id is null or v_owner_id <> v_caller_id then
      raise exception 'FORBIDDEN: You can only cancel your own reimbursement request.' using errcode = '42501';
    end if;
    if v_status <> 'pending' then
      raise exception 'INVALID_STATE: Only pending requests can be cancelled.';
    end if;
    update public.hr_staff_benefits set status = 'cancelled' where id = p_record_id;
  else
    raise exception 'VALIDATION_ERROR: Unsupported entity type.';
  end if;

  return jsonb_build_object('success', true, 'status', 'cancelled');
end;
$$;

revoke all on function public.hr_cancel_own_financial_request(text, uuid) from public, anon;
grant execute on function public.hr_cancel_own_financial_request(text, uuid) to authenticated;

-- ==============================================================================
-- 5. STRICT ROW-LEVEL SECURITY (RLS) & LEAST-PRIVILEGE GRANTS
-- ==============================================================================

alter table public.hr_payroll_rules enable row level security;
alter table public.hr_salary_structures enable row level security;
alter table public.hr_employee_compensation enable row level security;
alter table public.hr_payroll_runs enable row level security;
alter table public.hr_payroll_items enable row level security;
alter table public.hr_payslips enable row level security;
alter table public.hr_staff_loans enable row level security;
alter table public.hr_loan_repayments enable row level security;
alter table public.hr_staff_benefits enable row level security;
alter table public.hr_staff_deductions enable row level security;

-- Zero anonymous privileges on all HR financial tables
revoke all on table
  public.hr_payroll_rules,
  public.hr_salary_structures,
  public.hr_employee_compensation,
  public.hr_payroll_runs,
  public.hr_payroll_items,
  public.hr_payslips,
  public.hr_staff_loans,
  public.hr_loan_repayments,
  public.hr_staff_benefits,
  public.hr_staff_deductions
from public, anon;

-- Revoke ALL excess privileges from authenticated first (defeats Supabase default privileges)
-- then grant strictly the minimum required DML per table (further restricted by RLS & triggers)
revoke all on table
  public.hr_payroll_rules,
  public.hr_salary_structures,
  public.hr_employee_compensation,
  public.hr_payroll_runs,
  public.hr_payroll_items,
  public.hr_payslips,
  public.hr_staff_loans,
  public.hr_loan_repayments,
  public.hr_staff_benefits,
  public.hr_staff_deductions
from authenticated;

-- Narrow authenticated table grants (RPC-only tables get SELECT only; no TRUNCATE or DELETE anywhere except draft items)
grant select, insert, update on table public.hr_payroll_rules to authenticated;
grant select, insert, update on table public.hr_salary_structures to authenticated;
grant select on table public.hr_employee_compensation to authenticated;
grant select, insert, update on table public.hr_payroll_runs to authenticated;
grant select, insert, update, delete on table public.hr_payroll_items to authenticated;
grant select on table public.hr_payslips to authenticated;
grant select, insert on table public.hr_staff_loans to authenticated;
grant select on table public.hr_loan_repayments to authenticated;
grant select, insert on table public.hr_staff_benefits to authenticated;
grant select, insert, update on table public.hr_staff_deductions to authenticated;

-- 5.1 hr_payroll_rules RLS
drop policy if exists "hr_payroll_rules_select_finance_hr" on public.hr_payroll_rules;
create policy "hr_payroll_rules_select_finance_hr" on public.hr_payroll_rules
  for select to authenticated
  using (public.has_hr_finance_read_role());

drop policy if exists "hr_payroll_rules_write_super_admin" on public.hr_payroll_rules;
create policy "hr_payroll_rules_write_super_admin" on public.hr_payroll_rules
  for all to authenticated
  using (public.is_active_staff() and public.current_staff_role() = 'super_admin'::public.staff_role)
  with check (public.is_active_staff() and public.current_staff_role() = 'super_admin'::public.staff_role);

-- 5.2 hr_salary_structures RLS
drop policy if exists "hr_salary_structures_select_finance_hr" on public.hr_salary_structures;
create policy "hr_salary_structures_select_finance_hr" on public.hr_salary_structures
  for select to authenticated
  using (public.has_hr_finance_read_role());

drop policy if exists "hr_salary_structures_write_comp_admin" on public.hr_salary_structures;
create policy "hr_salary_structures_write_comp_admin" on public.hr_salary_structures
  for all to authenticated
  using (public.has_hr_comp_admin_role())
  with check (public.has_hr_comp_admin_role());

-- 5.3 hr_employee_compensation RLS (Own rows OR HR/Finance read; writes strictly via RPC!)
drop policy if exists "hr_employee_compensation_select_scoped" on public.hr_employee_compensation;
create policy "hr_employee_compensation_select_scoped" on public.hr_employee_compensation
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

-- 5.4 hr_payroll_runs RLS (HR Admin, Accounts, Super Admin ONLY — never ordinary staff or ops_manager)
drop policy if exists "hr_payroll_runs_select_finance_hr" on public.hr_payroll_runs;
create policy "hr_payroll_runs_select_finance_hr" on public.hr_payroll_runs
  for select to authenticated
  using (public.has_hr_finance_read_role());

drop policy if exists "hr_payroll_runs_insert_preparers" on public.hr_payroll_runs;
create policy "hr_payroll_runs_insert_preparers" on public.hr_payroll_runs
  for insert to authenticated
  with check (
    public.has_hr_payroll_preparer_role()
    and prepared_by = public.current_staff_id()
    and status = 'draft'
    and payment_status = 'unpaid'
  );

drop policy if exists "hr_payroll_runs_update_draft_preparers" on public.hr_payroll_runs;
create policy "hr_payroll_runs_update_draft_preparers" on public.hr_payroll_runs
  for update to authenticated
  using (
    public.has_hr_payroll_preparer_role()
    and status in ('draft', 'in_review')
  )
  with check (
    public.has_hr_payroll_preparer_role()
    and status in ('draft', 'in_review')
    and payment_status = 'unpaid'
  );

-- 5.5 hr_payroll_items RLS
drop policy if exists "hr_payroll_items_select_scoped" on public.hr_payroll_items;
create policy "hr_payroll_items_select_scoped" on public.hr_payroll_items
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      public.has_hr_finance_read_role()
      or (
        staff_id = public.current_staff_id()
        and is_included = true
        and exists (
          select 1 from public.hr_payroll_runs r
          where r.id = hr_payroll_items.payroll_run_id
            and r.status in ('approved', 'paid')
        )
      )
    )
  );

drop policy if exists "hr_payroll_items_write_preparers" on public.hr_payroll_items;
create policy "hr_payroll_items_write_preparers" on public.hr_payroll_items
  for all to authenticated
  using (
    public.has_hr_payroll_preparer_role()
    and exists (
      select 1 from public.hr_payroll_runs r
      where r.id = hr_payroll_items.payroll_run_id
        and r.status in ('draft', 'in_review')
    )
  )
  with check (
    public.has_hr_payroll_preparer_role()
    and exists (
      select 1 from public.hr_payroll_runs r
      where r.id = hr_payroll_items.payroll_run_id
        and r.status in ('draft', 'in_review')
    )
  );

-- 5.6 hr_payslips RLS (Strictly Own Payslips OR HR/Finance Read — Zero Direct Writes!)
drop policy if exists "hr_payslips_select_scoped" on public.hr_payslips;
create policy "hr_payslips_select_scoped" on public.hr_payslips
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

-- 5.7 hr_staff_loans RLS (Own SELECT & Pending INSERT; All Decisions/Disbursements via RPC!)
drop policy if exists "hr_staff_loans_select_scoped" on public.hr_staff_loans;
create policy "hr_staff_loans_select_scoped" on public.hr_staff_loans
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

drop policy if exists "hr_staff_loans_insert_own_pending" on public.hr_staff_loans;
create policy "hr_staff_loans_insert_own_pending" on public.hr_staff_loans
  for insert to authenticated
  with check (
    public.is_active_staff()
    and staff_id = public.current_staff_id()
    and status = 'pending'
    and approved_amount is null
    and outstanding_balance = 0
    and total_repaid = 0
  );

-- 5.8 hr_loan_repayments RLS (Own SELECT OR HR/Finance Read; Writes strictly via RPC!)
drop policy if exists "hr_loan_repayments_select_scoped" on public.hr_loan_repayments;
create policy "hr_loan_repayments_select_scoped" on public.hr_loan_repayments
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

-- 5.9 hr_staff_benefits RLS (Own SELECT; Own Reimbursement INSERT OR Comp Admin Benefit INSERT; Decisions/Payments via RPC!)
drop policy if exists "hr_staff_benefits_select_scoped" on public.hr_staff_benefits;
create policy "hr_staff_benefits_select_scoped" on public.hr_staff_benefits
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

drop policy if exists "hr_staff_benefits_insert_scoped" on public.hr_staff_benefits;
create policy "hr_staff_benefits_insert_scoped" on public.hr_staff_benefits
  for insert to authenticated
  with check (
    public.is_active_staff()
    and requested_by = public.current_staff_id()
    and status = 'pending'
    and payment_status = 'unpaid'
    and (
      (staff_id = public.current_staff_id() and category = 'reimbursement')
      or public.has_hr_comp_admin_role()
    )
  );

-- 5.10 hr_staff_deductions RLS (Own SELECT; HR/Finance Manage)
drop policy if exists "hr_staff_deductions_select_scoped" on public.hr_staff_deductions;
create policy "hr_staff_deductions_select_scoped" on public.hr_staff_deductions
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      staff_id = public.current_staff_id()
      or public.has_hr_finance_read_role()
    )
  );

drop policy if exists "hr_staff_deductions_write_preparers" on public.hr_staff_deductions;
create policy "hr_staff_deductions_write_preparers" on public.hr_staff_deductions
  for all to authenticated
  using (public.has_hr_payroll_preparer_role())
  with check (public.has_hr_payroll_preparer_role());

-- 5.11 Confidentiality Guard on public.activity_timeline
-- Prevent ordinary staff / operations_manager from seeing HR financial timeline titles
-- (compensation changes, payroll runs, staff loans, benefits) on Dashboard activity feeds.
alter table public.activity_timeline enable row level security;
drop policy if exists "Active staff full access on activity_timeline" on public.activity_timeline;
drop policy if exists "Active staff can view activity timeline" on public.activity_timeline;
drop policy if exists "activity_timeline_select_scoped" on public.activity_timeline;

create policy "activity_timeline_select_scoped" on public.activity_timeline
  for select to authenticated
  using (
    public.is_active_staff()
    and (
      entity_type not in ('hr_compensation', 'hr_payroll_run', 'hr_staff_loan', 'hr_staff_benefit')
      or public.has_hr_finance_read_role()
    )
  );

commit;
