-- =====================================================================
-- Step 5: owner/staff decisions.
--   decide_booking()   approve, or reject with a reason (awaiting_approval only)
--   cancel_booking()   cancel an approved booking with a reason
--   private.add_venue_member()  platform admin: attach an account to a venue
--
-- New error codes:
--   CB012 wrong status for this action   CB013 a reason is required   CB014 unknown decision
--   (Non-members get CB006 "booking not found", same as a wrong id.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Cancellation details (the spec only had reject_reason; a cancelled
-- customer deserves a reason too, and the team needs who/when).
-- ---------------------------------------------------------------------
alter table public.bookings
  add column cancel_reason text,                                         -- shown to the customer
  add column cancelled_at  timestamptz,
  add column cancelled_by  uuid references auth.users(id) on delete set null,
  add constraint bookings_cancel_needs_reason check (
    status <> 'cancelled' or length(trim(coalesce(cancel_reason, ''))) > 0);

create index bookings_cancelled_by_idx on public.bookings (cancelled_by);  -- cover the new foreign key

-- Members may read the new columns (step 2 granted columns one by one).
grant select (cancel_reason, cancelled_at, cancelled_by) on public.bookings to authenticated;

-- ---------------------------------------------------------------------
-- Shared lookup: lock the booking and confirm the caller is on its team.
-- Raises CB006 for both "no such booking" and "not your venue".
-- ---------------------------------------------------------------------
create or replace function private.lock_booking_for_member(p_booking_id uuid)
returns public.bookings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id for update;   -- lock: one decision at a time
  if not found or not private.is_venue_member(b.venue_id) then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;
  return b;
end;
$$;
revoke execute on function private.lock_booking_for_member(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- decide_booking(): approve or reject a booking that has a receipt.
-- Owners AND staff may decide (reviewing receipts is staff's main job).
-- ---------------------------------------------------------------------
create or replace function public.decide_booking(p_booking_id uuid, p_decision text, p_reason text default null)
returns table (status text, decided_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  b        public.bookings%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');   -- blank counts as no reason
begin
  b := private.lock_booking_for_member(p_booking_id);           -- CB006 if not found / not your venue

  if p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject' using errcode = 'CB014';
  end if;
  if b.status <> 'awaiting_approval' then
    raise exception 'Only bookings awaiting approval can be decided (this one is %)', b.status using errcode = 'CB012';
  end if;

  if p_decision = 'approve' then
    update public.bookings
       set status = 'approved', decided_at = now(), decided_by = (select auth.uid())
     where id = b.id;
    return query select 'approved'::text, now();
  else
    if v_reason is null then
      raise exception 'Please give the customer a reason for rejecting' using errcode = 'CB013';
    end if;
    update public.bookings                                       -- the step 1 trigger frees the slots
       set status = 'rejected', reject_reason = v_reason, decided_at = now(), decided_by = (select auth.uid())
     where id = b.id;
    return query select 'rejected'::text, now();
  end if;
end;
$$;
revoke execute on function public.decide_booking(uuid, text, text) from public, anon;
grant  execute on function public.decide_booking(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- cancel_booking(): cancel an approved booking (rain, repairs, no-show...).
-- ---------------------------------------------------------------------
create or replace function public.cancel_booking(p_booking_id uuid, p_reason text default null)
returns table (status text, cancelled_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  b        public.bookings%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  b := private.lock_booking_for_member(p_booking_id);

  if b.status <> 'approved' then
    raise exception 'Only approved bookings can be cancelled (this one is %)', b.status using errcode = 'CB012';
  end if;
  if v_reason is null then
    raise exception 'Please give the customer a reason for cancelling' using errcode = 'CB013';
  end if;

  update public.bookings                                         -- the step 1 trigger frees the slots
     set status = 'cancelled', cancel_reason = v_reason, cancelled_at = now(), cancelled_by = (select auth.uid())
   where id = b.id;
  return query select 'cancelled'::text, now();
end;
$$;
revoke execute on function public.cancel_booking(uuid, text) from public, anon;
grant  execute on function public.cancel_booking(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- get_booking_status(): now also returns cancel_reason.
-- (The return columns change, so the old version must be dropped first.)
-- ---------------------------------------------------------------------
drop function public.get_booking_status(uuid, text);
create function public.get_booking_status(p_booking_id uuid, p_access_token text)
returns table (code text, status text, amount numeric, hold_expires_at timestamptz, reject_reason text,
               cancel_reason text, venue_slug text, venue_name text, court_name text, slots jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select b.code,
         case when b.status = 'held' and b.hold_expires_at <= now() then 'expired' else b.status end,
         b.amount,
         b.hold_expires_at,
         b.reject_reason,
         b.cancel_reason,
         v.slug,
         v.name,
         c.name,
         coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                     from public.booking_slots s where s.booking_id = b.id), '[]'::jsonb)
    from public.bookings b
    join public.venues v on v.id = b.venue_id
    join public.courts c on c.id = b.court_id
   where b.id = p_booking_id
     and b.access_token_hash = encode(sha256(convert_to(coalesce(p_access_token, ''), 'UTF8')), 'hex');
  if not found then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;
end;
$$;
revoke execute on function public.get_booking_status(uuid, text) from public;
grant  execute on function public.get_booking_status(uuid, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Platform admin tool: attach an existing account (by email) to a venue.
-- Run it in the Supabase SQL editor, e.g.
--   select private.add_venue_member('the-court', 'owner@example.com', 'owner');
-- Nobody on the website can call it: private schema + no execute grants.
-- ---------------------------------------------------------------------
create or replace function private.add_venue_member(p_venue_slug text, p_email text, p_role text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_venue uuid;
  v_user  uuid;
begin
  select id into v_venue from public.venues where slug = p_venue_slug;
  if not found then
    raise exception 'No venue with slug %', p_venue_slug using errcode = 'P0002';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if not found then
    raise exception 'No account with email % (invite them in Authentication first)', p_email using errcode = 'P0002';
  end if;
  insert into public.venue_members (venue_id, user_id, role)
  values (v_venue, v_user, p_role)
  on conflict (venue_id, user_id) do update set role = excluded.role;   -- re-running changes the role
end;
$$;
revoke execute on function private.add_venue_member(text, text, text) from public, anon, authenticated;
