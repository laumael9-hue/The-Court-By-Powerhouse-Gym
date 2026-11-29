-- =====================================================================
-- Step 8: customer flow support.
--   1. create_booking becomes server-only: browsers must go through the
--      create-booking Edge Function, which checks Turnstile first.
--   2. get_booking_status_by_code(): powers the /b/{code}?t={token} page.
--   3. release_hold(): the customer's "I changed my mind" button.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Close the bot-check gap (CLAUDE.md "Turnstile gap"): no direct calls.
-- ---------------------------------------------------------------------
revoke execute on function public.create_booking(text, uuid, timestamptz[], text, text, text, boolean, text)
  from anon, authenticated;
grant execute on function public.create_booking(text, uuid, timestamptz[], text, text, text, boolean, text)
  to service_role;

-- ---------------------------------------------------------------------
-- 2. Status by booking code + token. Also returns the booking id (the
--    receipt upload needs it) and the venue's payment QR path.
--    Wrong code and wrong token give the same CB006 error.
-- ---------------------------------------------------------------------
create or replace function public.get_booking_status_by_code(p_code text, p_access_token text)
returns table (booking_id uuid, code text, status text, amount numeric, hold_expires_at timestamptz,
               reject_reason text, cancel_reason text, venue_slug text, venue_name text, court_name text,
               slots jsonb, payment_qr_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
begin
  select b.id into v_id from public.bookings b where b.code = upper(trim(coalesce(p_code, '')));
  if not found then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;
  return query
  select v_id, s.code, s.status, s.amount, s.hold_expires_at, s.reject_reason, s.cancel_reason,
         s.venue_slug, s.venue_name, s.court_name, s.slots, v.payment_qr_path
    from public.get_booking_status(v_id, p_access_token) s     -- checks the token (CB006 if wrong)
    join public.venues v on v.slug = s.venue_slug;
end;
$$;
revoke execute on function public.get_booking_status_by_code(text, text) from public;
grant  execute on function public.get_booking_status_by_code(text, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. release_hold(): the customer gives the slot back before paying.
--    Uses the existing held -> expired move, which frees the slot.
-- ---------------------------------------------------------------------
create or replace function public.release_hold(p_booking_id uuid, p_access_token text)
returns table (status text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  b public.bookings%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found
     or b.access_token_hash <> encode(sha256(convert_to(coalesce(p_access_token, ''), 'UTF8')), 'hex') then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;
  if b.status <> 'held' then
    raise exception 'Only a booking waiting for payment can be released (this one is %)', b.status using errcode = 'CB012';
  end if;
  update public.bookings set status = 'expired' where id = b.id;   -- trigger frees the slot
  return query select 'expired'::text;
end;
$$;
revoke execute on function public.release_hold(uuid, text) from public;
grant  execute on function public.release_hold(uuid, text) to anon, authenticated, service_role;
