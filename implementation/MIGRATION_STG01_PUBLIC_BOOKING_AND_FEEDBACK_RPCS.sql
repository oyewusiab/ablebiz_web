-- ==============================================================================
-- ABLEBIZ PHASE 2A — STG-01 REMEDIATION MIGRATION (HARDENED)
-- Secure Public Appointment Booking, Booking Lookup & Client Feedback RPCs
-- Target: Staging Supabase project (lrbegezsemnxzovjpykg) ONLY during Phase 2A
-- ==============================================================================
-- Security Model:
--   1. NO anonymous direct table INSERT / SELECT / UPDATE / DELETE / TRUNCATE on
--      public.appointments or public.client_feedback; NO authenticated TRUNCATE.
--   2. Public submissions flow strictly through validated SECURITY DEFINER RPCs
--      with fixed search_path = public, extensions, pg_temp (pg_temp pinned last).
--   3. Server-side input validation, control-character sanitization, length
--      bounds, allowlists, duplicate detection (phone/email/token/content),
--      per-phone & per-email 24h rate limits, and rolling burst caps prevent abuse.
--   4. Public feedback is forced to status = 'under_review' and
--      is_verified = false (anonymous callers cannot self-verify/self-publish).
--   5. Public booking lookup returns ONLY safe non-PII status metadata.
-- ==============================================================================

begin;

-- 0. Preflight dependency check (fail-closed if Phase 9-11 tables are absent)
do $$
begin
  if to_regclass('public.appointments') is null then
    raise exception 'PREFLIGHT_FAILED: Required table public.appointments is missing.';
  end if;
  if to_regclass('public.client_feedback') is null then
    raise exception 'PREFLIGHT_FAILED: Required table public.client_feedback is missing.';
  end if;
end $$;

-- 1. Defense-in-depth: revoke direct anonymous table privileges & authenticated TRUNCATE
revoke all on table public.appointments from anon;
revoke all on table public.client_feedback from anon;
revoke truncate on table public.appointments, public.client_feedback from authenticated;

alter table public.appointments enable row level security;
alter table public.client_feedback enable row level security;

-- ------------------------------------------------------------------------------
-- 2. RPC: public.ablebiz_create_public_booking
-- ------------------------------------------------------------------------------
create or replace function public.ablebiz_create_public_booking(
  p_client_name       text,
  p_client_phone      text,
  p_client_email      text default null,
  p_appointment_type  text default 'general_advisory',
  p_appointment_date  date default null,
  p_start_time        time default null,
  p_meeting_location  text default 'office',
  p_purpose           text default null,
  p_timezone          text default 'Africa/Lagos'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_name             text := trim(regexp_replace(coalesce(p_client_name, ''), '[[:cntrl:]]', '', 'g'));
  v_phone            text := trim(regexp_replace(coalesce(p_client_phone, ''), '[[:cntrl:]]', '', 'g'));
  v_phone_digits     text;
  v_email            text := nullif(lower(trim(regexp_replace(coalesce(p_client_email, ''), '[[:cntrl:]]', '', 'g'))), '');
  v_type_key         text := lower(trim(coalesce(p_appointment_type, 'general_advisory')));
  v_type_name        text;
  v_duration_minutes integer;
  v_location         text := lower(trim(coalesce(p_meeting_location, 'office')));
  v_purpose          text := nullif(trim(regexp_replace(coalesce(p_purpose, ''), '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g')), '');
  v_timezone         text := coalesce(nullif(trim(coalesce(p_timezone, '')), ''), 'Africa/Lagos');
  v_today_lagos      date := (now() at time zone 'Africa/Lagos')::date;
  v_end_time         time;
  v_ref_code         text;
  v_booking_id       uuid;
  v_recent_phone_cnt integer;
  v_recent_email_cnt integer;
  v_recent_burst_cnt integer;
  v_try              integer := 0;
begin
  -- Validate client name
  if char_length(v_name) < 2 then
    raise exception 'name_required' using hint = 'Please provide your full name (at least 2 characters).';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'name_too_long' using hint = 'Full name must be 120 characters or fewer.';
  end if;

  -- Validate client phone
  if v_phone = '' then
    raise exception 'phone_required' using hint = 'Please provide a reachable phone number.';
  end if;
  if char_length(v_phone) > 30 then
    raise exception 'phone_invalid' using hint = 'Phone number format is too long.';
  end if;
  v_phone_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  if char_length(v_phone_digits) < 7 or char_length(v_phone_digits) > 16 then
    raise exception 'phone_invalid' using hint = 'Please provide a valid phone number with 7 to 16 digits.';
  end if;

  -- Validate optional email
  if v_email is not null then
    if char_length(v_email) > 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'email_invalid' using hint = 'Please enter a valid email address.';
    end if;
  end if;

  -- Resolve authoritative consultation category & duration server-side
  case v_type_key
    when 'business_reg' then
      v_type_name := 'Business Name Registration Advisory';
      v_duration_minutes := 45;
    when 'company_inc' then
      v_type_name := 'Company Incorporation (LTD) Consultation';
      v_duration_minutes := 60;
    when 'ngo_trustee' then
      v_type_name := 'NGO & Incorporated Trustee Advisory';
      v_duration_minutes := 60;
    when 'annual_returns' then
      v_type_name := 'CAC Annual Returns & Compliance Advisory';
      v_duration_minutes := 45;
    when 'scuml_tcc' then
      v_type_name := 'SCUML & Tax Compliance Consultation';
      v_duration_minutes := 45;
    when 'general_advisory' then
      v_type_name := 'General Business Legal & Corporate Advisory';
      v_duration_minutes := 30;
    else
      raise exception 'invalid_appointment_type' using hint = 'Selected consultation type is not valid.';
  end case;

  -- Validate appointment date (today through +90 days in Africa/Lagos)
  if p_appointment_date is null then
    raise exception 'appointment_date_required' using hint = 'Please select an appointment date.';
  end if;
  if p_appointment_date < v_today_lagos or p_appointment_date > (v_today_lagos + 90) then
    raise exception 'appointment_date_out_of_range' using hint = 'Appointment date must be between today and 90 days ahead.';
  end if;

  -- Validate start time within business consultation hours (08:00 - 17:00 WAT)
  if p_start_time is null then
    raise exception 'start_time_required' using hint = 'Please select a preferred time slot.';
  end if;
  if p_start_time < time '08:00' or p_start_time > time '17:00' then
    raise exception 'invalid_time_slot' using hint = 'Consultations can only be booked between 08:00 and 17:00 WAT.';
  end if;

  v_end_time := (p_start_time + make_interval(mins => v_duration_minutes))::time;
  if v_end_time <= p_start_time then
    raise exception 'invalid_time_slot' using hint = 'Calculated end time is invalid.';
  end if;

  -- Validate meeting location against public allowlist
  if v_location not in ('office', 'google_meet', 'zoom', 'phone_call', 'whatsapp_call') then
    raise exception 'invalid_meeting_location' using hint = 'Selected meeting channel is not supported for public bookings.';
  end if;

  -- Validate optional purpose length
  if v_purpose is not null and char_length(v_purpose) > 1000 then
    raise exception 'purpose_too_long' using hint = 'Consultation brief must be 1,000 characters or fewer.';
  end if;

  -- Validate timezone against pg_timezone_names (or safe default)
  if char_length(v_timezone) > 64 or not exists (select 1 from pg_timezone_names where name = v_timezone) then
    raise exception 'invalid_timezone' using hint = 'Provided timezone is not recognized.';
  end if;

  -- Duplicate slot protection for the same normalized phone OR same email + date + start_time
  if exists (
    select 1
    from public.appointments a
    where a.is_public_booking = true
      and a.appointment_date = p_appointment_date
      and a.start_time = p_start_time
      and a.status not in ('cancelled', 'client_did_not_attend')
      and (
        regexp_replace(coalesce(a.client_contact_phone, ''), '[^0-9]', '', 'g') = v_phone_digits
        or (v_email is not null and lower(trim(coalesce(a.client_contact_email, ''))) = v_email)
      )
  ) then
    raise exception 'duplicate_booking_slot' using hint = 'A booking already exists for this contact at the selected date and time.';
  end if;

  -- Per-phone 24-hour anti-spam limit (max 3 public bookings per normalized phone / 24h)
  select count(*)
  into v_recent_phone_cnt
  from public.appointments a
  where a.is_public_booking = true
    and a.created_at >= (now() - interval '24 hours')
    and regexp_replace(coalesce(a.client_contact_phone, ''), '[^0-9]', '', 'g') = v_phone_digits;

  if v_recent_phone_cnt >= 3 then
    raise exception 'booking_rate_limit_exceeded' using hint = 'Too many bookings were submitted recently for this phone number. Please contact us on WhatsApp.';
  end if;

  -- Per-email 24-hour anti-spam limit (max 3 public bookings per normalized email / 24h)
  if v_email is not null then
    select count(*)
    into v_recent_email_cnt
    from public.appointments a
    where a.is_public_booking = true
      and a.created_at >= (now() - interval '24 hours')
      and lower(trim(coalesce(a.client_contact_email, ''))) = v_email;

    if v_recent_email_cnt >= 3 then
      raise exception 'booking_rate_limit_exceeded' using hint = 'Too many bookings were submitted recently for this email address. Please contact us on WhatsApp.';
    end if;
  end if;

  -- Global public booking burst cap (max 30 public bookings per rolling hour)
  select count(*)
  into v_recent_burst_cnt
  from public.appointments a
  where a.is_public_booking = true
    and a.created_at >= (now() - interval '1 hour');

  if v_recent_burst_cnt >= 30 then
    raise exception 'booking_burst_limit_exceeded' using hint = 'Online booking volume is temporarily high. Please try again shortly or reach us on WhatsApp.';
  end if;

  -- Insert booking with server-generated unique reference code
  loop
    v_try := v_try + 1;
    if v_try > 10 then
      raise exception 'booking_insert_failed' using hint = 'Could not generate a unique booking reference. Please try again.';
    end if;

    v_ref_code := 'APT-' || to_char(v_today_lagos, 'YYYY') || '-' || upper(encode(gen_random_bytes(3), 'hex'));

    begin
      insert into public.appointments (
        reference_code,
        title,
        client_contact_name,
        client_contact_phone,
        client_contact_email,
        appointment_date,
        start_time,
        end_time,
        duration_minutes,
        timezone,
        meeting_location,
        purpose,
        status,
        is_public_booking
      ) values (
        v_ref_code,
        v_type_name || ' — ' || v_name,
        v_name,
        v_phone,
        v_email,
        p_appointment_date,
        p_start_time,
        v_end_time,
        v_duration_minutes,
        v_timezone,
        v_location,
        v_purpose,
        'scheduled',
        true
      )
      returning id into v_booking_id;

      exit;
    exception when unique_violation then
      -- Retry reference code generation on rare collision
    end;
  end loop;

  return jsonb_build_object(
    'id',               v_booking_id,
    'reference_code',   v_ref_code,
    'type_name',        v_type_name,
    'title',            v_type_name || ' — ' || v_name,
    'appointment_date', to_char(p_appointment_date, 'YYYY-MM-DD'),
    'start_time',       to_char(p_start_time, 'HH24:MI'),
    'end_time',         to_char(v_end_time, 'HH24:MI'),
    'duration_minutes', v_duration_minutes,
    'meeting_location', v_location,
    'status',           'scheduled',
    'timezone',         v_timezone
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. RPC: public.ablebiz_lookup_public_booking
-- ------------------------------------------------------------------------------
create or replace function public.ablebiz_lookup_public_booking(
  p_reference_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ref text := upper(trim(coalesce(p_reference_code, '')));
  v_row record;
begin
  if char_length(v_ref) < 6 or char_length(v_ref) > 32 then
    raise exception 'invalid_reference_code' using hint = 'Please enter a valid appointment reference code.';
  end if;

  -- Restrict format to expected alphanumeric + hyphen tokens
  if v_ref !~ '^[A-Z0-9-]+$' then
    raise exception 'invalid_reference_code' using hint = 'Reference code may only contain letters, numbers, and hyphens.';
  end if;

  select
    a.reference_code,
    split_part(a.title, ' — ', 1) as service_title,
    to_char(a.appointment_date, 'YYYY-MM-DD') as appointment_date,
    to_char(a.start_time, 'HH24:MI') as start_time,
    to_char(a.end_time, 'HH24:MI') as end_time,
    a.duration_minutes,
    a.meeting_location,
    a.status,
    a.timezone
  into v_row
  from public.appointments a
  where upper(a.reference_code) = v_ref
    and a.is_public_booking = true
  limit 1;

  if not found then
    return null;
  end if;

  -- Returns ONLY safe non-PII booking status metadata (no name/phone/email/internal_notes)
  return jsonb_build_object(
    'reference_code',   v_row.reference_code,
    'title',            v_row.service_title,
    'appointment_date', v_row.appointment_date,
    'start_time',       v_row.start_time,
    'end_time',         v_row.end_time,
    'duration_minutes', v_row.duration_minutes,
    'meeting_location', v_row.meeting_location,
    'status',           v_row.status,
    'timezone',         v_row.timezone
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 4. RPC: public.ablebiz_submit_client_feedback
-- ------------------------------------------------------------------------------
create or replace function public.ablebiz_submit_client_feedback(
  p_rating                  integer,
  p_professionalism_rating  integer default null,
  p_timeliness_rating       integer default null,
  p_communication_rating    integer default null,
  p_recommendation_score    integer default null,
  p_comments                text default null,
  p_client_name             text default null,
  p_client_phone            text default null,
  p_client_email            text default null,
  p_submission_token        text default null,
  p_service_label           text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_comments          text := nullif(trim(regexp_replace(coalesce(p_comments, ''), '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g')), '');
  v_client_name       text := nullif(trim(regexp_replace(coalesce(p_client_name, ''), '[[:cntrl:]]', '', 'g')), '');
  v_client_phone      text := nullif(trim(regexp_replace(coalesce(p_client_phone, ''), '[[:cntrl:]]', '', 'g')), '');
  v_phone_digits      text;
  v_client_email      text := nullif(lower(trim(regexp_replace(coalesce(p_client_email, ''), '[[:cntrl:]]', '', 'g'))), '');
  v_token             text := nullif(trim(coalesce(p_submission_token, '')), '');
  v_service_label     text := nullif(trim(regexp_replace(coalesce(p_service_label, ''), '[[:cntrl:]]', '', 'g')), '');
  v_feedback_id       uuid;
  v_created_at        timestamptz;
  v_recent_phone_cnt  integer;
  v_recent_email_cnt  integer;
  v_recent_anon_cnt   integer;
  v_recent_global_cnt integer;
begin
  -- Validate overall rating (mandatory 1..5)
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'rating_out_of_range' using hint = 'Overall satisfaction rating must be between 1 and 5.';
  end if;

  -- Validate optional dimension ratings (1..5)
  if p_professionalism_rating is not null and (p_professionalism_rating < 1 or p_professionalism_rating > 5) then
    raise exception 'dimension_rating_out_of_range' using hint = 'Professionalism rating must be between 1 and 5.';
  end if;
  if p_timeliness_rating is not null and (p_timeliness_rating < 1 or p_timeliness_rating > 5) then
    raise exception 'dimension_rating_out_of_range' using hint = 'Timeliness rating must be between 1 and 5.';
  end if;
  if p_communication_rating is not null and (p_communication_rating < 1 or p_communication_rating > 5) then
    raise exception 'dimension_rating_out_of_range' using hint = 'Communication rating must be between 1 and 5.';
  end if;

  -- Validate optional recommendation score (1..10)
  if p_recommendation_score is not null and (p_recommendation_score < 1 or p_recommendation_score > 10) then
    raise exception 'recommendation_score_out_of_range' using hint = 'Recommendation score must be between 1 and 10.';
  end if;

  -- Validate field lengths & token syntax
  if v_comments is not null and char_length(v_comments) > 2000 then
    raise exception 'comments_too_long' using hint = 'Feedback comments must be 2,000 characters or fewer.';
  end if;
  if v_client_name is not null and char_length(v_client_name) > 120 then
    raise exception 'client_name_too_long' using hint = 'Name must be 120 characters or fewer.';
  end if;
  if v_service_label is not null and char_length(v_service_label) > 120 then
    raise exception 'service_label_too_long' using hint = 'Service reference must be 120 characters or fewer.';
  end if;
  if v_token is not null then
    if char_length(v_token) < 4 or char_length(v_token) > 120 or v_token !~ '^[A-Za-z0-9._-]+$' then
      raise exception 'submission_token_invalid' using hint = 'Submission token format is invalid.';
    end if;
  end if;

  -- Validate optional phone
  if v_client_phone is not null then
    if char_length(v_client_phone) > 30 then
      raise exception 'phone_invalid' using hint = 'Phone number format is too long.';
    end if;
    v_phone_digits := regexp_replace(v_client_phone, '[^0-9]', '', 'g');
    if char_length(v_phone_digits) < 7 or char_length(v_phone_digits) > 16 then
      raise exception 'phone_invalid' using hint = 'Please provide a valid phone number with 7 to 16 digits.';
    end if;
  end if;

  -- Validate optional email
  if v_client_email is not null then
    if char_length(v_client_email) > 160 or v_client_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'email_invalid' using hint = 'Please enter a valid email address.';
    end if;
  end if;

  -- Duplicate token protection (prevents re-submitting the same survey link token)
  if v_token is not null then
    if exists (select 1 from public.client_feedback cf where cf.submission_token = v_token) then
      raise exception 'duplicate_feedback_submission' using hint = 'Feedback has already been recorded for this survey link.';
    end if;
  else
    v_token := 'pub-' || encode(gen_random_bytes(8), 'hex');
  end if;

  -- Per-phone 24-hour anti-spam limit & 10-minute duplicate guard (even with empty comments)
  if v_phone_digits is not null then
    if exists (
      select 1
      from public.client_feedback cf
      where cf.created_at >= (now() - interval '10 minutes')
        and cf.rating = p_rating
        and regexp_replace(coalesce(cf.client_phone, ''), '[^0-9]', '', 'g') = v_phone_digits
        and lower(coalesce(cf.comments, '')) = lower(coalesce(v_comments, ''))
    ) then
      raise exception 'duplicate_feedback_submission' using hint = 'This feedback was already submitted moments ago.';
    end if;

    select count(*)
    into v_recent_phone_cnt
    from public.client_feedback cf
    where cf.created_at >= (now() - interval '24 hours')
      and regexp_replace(coalesce(cf.client_phone, ''), '[^0-9]', '', 'g') = v_phone_digits;

    if v_recent_phone_cnt >= 3 then
      raise exception 'feedback_rate_limit_exceeded' using hint = 'Too many feedback submissions were received recently for this phone number.';
    end if;
  end if;

  -- Per-email 24-hour anti-spam limit & 10-minute duplicate guard
  if v_client_email is not null then
    if exists (
      select 1
      from public.client_feedback cf
      where cf.created_at >= (now() - interval '10 minutes')
        and cf.rating = p_rating
        and lower(trim(coalesce(cf.client_email, ''))) = v_client_email
        and lower(coalesce(cf.comments, '')) = lower(coalesce(v_comments, ''))
    ) then
      raise exception 'duplicate_feedback_submission' using hint = 'This feedback was already submitted moments ago.';
    end if;

    select count(*)
    into v_recent_email_cnt
    from public.client_feedback cf
    where cf.created_at >= (now() - interval '24 hours')
      and lower(trim(coalesce(cf.client_email, ''))) = v_client_email;

    if v_recent_email_cnt >= 3 then
      raise exception 'feedback_rate_limit_exceeded' using hint = 'Too many feedback submissions were received recently for this email address.';
    end if;
  end if;

  -- Short-window duplicate content protection (same rating + name + comments within 10 minutes)
  if v_comments is not null then
    if exists (
      select 1
      from public.client_feedback cf
      where cf.created_at >= (now() - interval '10 minutes')
        and cf.rating = p_rating
        and lower(coalesce(cf.client_name, '')) = lower(coalesce(v_client_name, ''))
        and lower(coalesce(cf.comments, '')) = lower(v_comments)
    ) then
      raise exception 'duplicate_feedback_submission' using hint = 'This feedback was already submitted moments ago.';
    end if;
  end if;

  -- Unidentified anonymous burst protection (prevents flooding with NULL phone & NULL email)
  if v_phone_digits is null and v_client_email is null then
    select count(*)
    into v_recent_anon_cnt
    from public.client_feedback cf
    where cf.source = 'client_portal'
      and cf.client_phone is null
      and cf.client_email is null
      and cf.created_at >= (now() - interval '15 minutes');

    if v_recent_anon_cnt >= 10 then
      raise exception 'feedback_burst_limit_exceeded' using hint = 'Too many anonymous feedback submissions were received recently. Please include your phone number or try again shortly.';
    end if;
  end if;

  -- Global public feedback rolling 1-hour burst cap
  select count(*)
  into v_recent_global_cnt
  from public.client_feedback cf
  where cf.source = 'client_portal'
    and cf.created_at >= (now() - interval '1 hour');

  if v_recent_global_cnt >= 40 then
    raise exception 'feedback_burst_limit_exceeded' using hint = 'Feedback submission volume is temporarily high. Please try again shortly or reach us on WhatsApp.';
  end if;

  -- Insert feedback with server-enforced moderation defaults (under_review, unverified)
  insert into public.client_feedback (
    rating,
    professionalism_rating,
    timeliness_rating,
    communication_rating,
    recommendation_score,
    comments,
    survey_response,
    source,
    submission_token,
    client_name,
    client_phone,
    client_email,
    is_verified,
    status
  ) values (
    p_rating,
    p_professionalism_rating,
    p_timeliness_rating,
    p_communication_rating,
    p_recommendation_score,
    v_comments,
    case
      when v_service_label is not null then jsonb_build_object('service_label', v_service_label)
      else '{}'::jsonb
    end,
    'client_portal',
    v_token,
    v_client_name,
    v_client_phone,
    v_client_email,
    false,
    'under_review'
  )
  returning id, created_at into v_feedback_id, v_created_at;

  return jsonb_build_object(
    'id',           v_feedback_id,
    'status',       'under_review',
    'is_verified',  false,
    'submitted_at', v_created_at
  );
end;
$$;

-- ------------------------------------------------------------------------------
-- 5. Narrow Execution Grants (PUBLIC revoked; anon & authenticated granted)
-- ------------------------------------------------------------------------------
revoke all on function public.ablebiz_create_public_booking(text, text, text, text, date, time, text, text, text) from public;
grant execute on function public.ablebiz_create_public_booking(text, text, text, text, date, time, text, text, text) to anon, authenticated;

revoke all on function public.ablebiz_lookup_public_booking(text) from public;
grant execute on function public.ablebiz_lookup_public_booking(text) to anon, authenticated;

revoke all on function public.ablebiz_submit_client_feedback(integer, integer, integer, integer, integer, text, text, text, text, text, text) from public;
grant execute on function public.ablebiz_submit_client_feedback(integer, integer, integer, integer, integer, text, text, text, text, text, text) to anon, authenticated;

commit;
