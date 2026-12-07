-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-01 ROLLBACK SCRIPT
-- Reverts MIGRATION_STG01_PUBLIC_BOOKING_AND_FEEDBACK_RPCS.sql safely
-- ==============================================================================

begin;

drop function if exists public.ablebiz_create_public_booking(text, text, text, text, date, time, text, text, text);
drop function if exists public.ablebiz_lookup_public_booking(text);
drop function if exists public.ablebiz_submit_client_feedback(integer, integer, integer, integer, integer, text, text, text, text, text, text);

commit;
