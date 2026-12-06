-- ==============================================================================
-- ABLEBIZ SUITE — HR FINANCIAL MANAGEMENT SAFE ROLLBACK SCRIPT
-- File: implementation/ROLLBACK_HR_FINANCIAL_MANAGEMENT.sql
-- ==============================================================================
-- SAFETY POLICY:
--   - Non-destructive operational rollback: preserves all HR financial tables,
--     payslips, loan ledgers, Finance expense links, and audit logs.
--   - NEVER alters or weakens REC-03 controls on staff_profiles, admin_users,
--     or roles_permissions.
--   - Deactivates configurable statutory payroll rules and revokes execute on
--     HR financial workflow RPCs so no new payroll runs or disbursements can
--     be posted during an incident freeze.
-- ==============================================================================

begin;

-- 1. Deactivate all configurable statutory payroll rules
update public.hr_payroll_rules
set is_active = false,
    notes = coalesce(notes, '') || ' | Deactivated by operational rollback'
where is_active = true;

-- 2. Revoke client execution of HR financial workflow RPCs (freeze mutations)
revoke execute on function public.hr_upsert_employee_compensation(uuid, uuid, numeric, numeric, numeric, jsonb, boolean, boolean, date, text, text, text, text, text) from authenticated;
revoke execute on function public.hr_submit_payroll_run(uuid) from authenticated;
revoke execute on function public.hr_approve_payroll_run(uuid, text) from authenticated;
revoke execute on function public.hr_confirm_payroll_payment(uuid, text, text, date, text) from authenticated;
revoke execute on function public.hr_cancel_payroll_run(uuid, text) from authenticated;
revoke execute on function public.hr_decide_staff_loan(uuid, text, numeric, integer, date, text) from authenticated;
revoke execute on function public.hr_disburse_staff_loan(uuid, text, text, date) from authenticated;
revoke execute on function public.hr_record_loan_repayment(uuid, numeric, text, date, text, text) from authenticated;
revoke execute on function public.hr_decide_staff_benefit(uuid, text, text) from authenticated;
revoke execute on function public.hr_confirm_benefit_payment(uuid, text, text, date) from authenticated;
revoke execute on function public.hr_cancel_own_financial_request(text, uuid) from authenticated;

commit;
