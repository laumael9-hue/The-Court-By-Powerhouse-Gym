-- =====================================================================
-- Step 2: Row Level Security policies, privileges and helper functions.
--
-- Two layers protect every table:
--   1. Privileges (GRANT/REVOKE): which columns and actions a role may use at all.
--   2. RLS policies: which ROWS that role may see or change.
-- Roles (from Supabase):
--   anon          = visitor without login
--   authenticated = logged-in owner/staff (auth.uid() = their user id)
--   service_role  = server-only key (Edge Functions); bypasses RLS
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper functions used by the policies
-- security definer: runs with the function owner's rights, so it can read
-- venue_members without being blocked by venue_members' own RLS (which would
-- otherwise loop back into this same check).
-- ---------------------------------------------------------------------
create or replace function public.is_venue_member(p_venue_id uuid)
returns boolean
language sql
stable                                   -- same answer within one query: lets Postgres cache it
security definer
set search_path = ''                     -- everything below is schema-qualified
as $$
  select exists (
    select 1 from public.venue_members m
    where m.venue_id = p_venue_id
      and m.user_id = (select auth.uid())     -- the logged-in user
  );
$$;

create or replace function public.is_venue_owner(p_venue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.venue_members m
    where m.venue_id = p_venue_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'                     -- owners only
  );
$$;

-- Members read their venue's alert email through this function, because the
-- alert_email column itself is not readable by any API role (see grants below).
create or replace function public.get_venue_alert_email(p_venue_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select v.alert_email from public.venues v
  where v.id = p_venue_id
    and public.is_venue_member(v.id);          -- non-members get null
$$;

-- Only logged-in users need these. Visitors (anon) get no access to them.
revoke execute on function public.is_venue_member(uuid)        from public, anon;
revoke execute on function public.is_venue_owner(uuid)         from public, anon;
revoke execute on function public.get_venue_alert_email(uuid)  from public, anon;
grant  execute on function public.is_venue_member(uuid)        to authenticated;
grant  execute on function public.is_venue_owner(uuid)         to authenticated;
grant  execute on function public.get_venue_alert_email(uuid)  to authenticated;

-- Trigger functions are only called by triggers; nobody needs to call them directly.
revoke execute on function public.bookings_normalize_phone()   from public, anon, authenticated;
revoke execute on function public.bookings_guard_status()      from public, anon, authenticated;
revoke execute on function public.bookings_free_slots()        from public, anon, authenticated;
revoke execute on function public.booking_slots_no_reactivate() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Privileges: start from nothing, then grant only what each role needs.
-- (Supabase grants ALL on new tables to anon/authenticated by default.)
-- ---------------------------------------------------------------------
revoke all on public.venues, public.venue_members, public.courts, public.price_rules,
              public.bookings, public.booking_slots
  from anon, authenticated;

-- venues: public columns only. alert_email is never directly readable.
grant select (id, slug, name, timezone, open_hour, close_hour, slot_minutes, hold_minutes,
              payment_qr_path, logo_path, booking_code_prefix, is_active, created_at)
  on public.venues to anon, authenticated;
-- Owners may edit these settings (RLS below limits it to their own venue).
-- slug, booking_code_prefix, timezone and is_active stay platform-managed.
grant update (name, open_hour, close_hour, slot_minutes, hold_minutes,
              payment_qr_path, logo_path, alert_email)
  on public.venues to authenticated;

-- courts and price_rules: everyone reads; owners write (RLS limits to own venue)
grant select on public.courts, public.price_rules to anon, authenticated;
grant insert, update, delete on public.courts, public.price_rules to authenticated;

-- venue_members: logged-in users read their team. Changes are platform-managed (service role).
grant select on public.venue_members to authenticated;

-- bookings: members read everything except the customer's token hash.
-- No insert/update/delete: all changes go through the booking RPCs (steps 3-5).
grant select (id, venue_id, court_id, code, customer_name, customer_phone, customer_email,
              is_member, member_id, amount, status, hold_expires_at, reference_no, receipt_path,
              submitted_at, decided_at, decided_by, reject_reason, created_at)
  on public.bookings to authenticated;

-- booking_slots: members read; changes only through RPCs.
grant select on public.booking_slots to authenticated;

-- ---------------------------------------------------------------------
-- RLS policies: venues
-- ---------------------------------------------------------------------
create policy venues_public_read on public.venues
  for select to anon, authenticated
  using (is_active);                                   -- anyone: active venues

create policy venues_member_read on public.venues
  for select to authenticated
  using (public.is_venue_member(id));                  -- members: their venue even if inactive

create policy venues_owner_update on public.venues
  for update to authenticated
  using (public.is_venue_owner(id))                    -- which rows they may target
  with check (public.is_venue_owner(id));              -- what the row may look like after

-- ---------------------------------------------------------------------
-- RLS policies: courts
-- ---------------------------------------------------------------------
create policy courts_public_read on public.courts
  for select to anon, authenticated
  using (is_active and exists (                        -- active court of an active venue
    select 1 from public.venues v where v.id = venue_id and v.is_active));

create policy courts_member_read on public.courts
  for select to authenticated
  using (public.is_venue_member(venue_id));            -- members also see hidden courts

create policy courts_owner_insert on public.courts
  for insert to authenticated
  with check (public.is_venue_owner(venue_id));

create policy courts_owner_update on public.courts
  for update to authenticated
  using (public.is_venue_owner(venue_id))
  with check (public.is_venue_owner(venue_id));

create policy courts_owner_delete on public.courts
  for delete to authenticated
  using (public.is_venue_owner(venue_id));             -- courts with bookings can't be deleted anyway (FK)

-- ---------------------------------------------------------------------
-- RLS policies: price_rules
-- ---------------------------------------------------------------------
create policy price_rules_public_read on public.price_rules
  for select to anon, authenticated
  using (exists (select 1 from public.venues v where v.id = venue_id and v.is_active));

create policy price_rules_member_read on public.price_rules
  for select to authenticated
  using (public.is_venue_member(venue_id));

create policy price_rules_owner_insert on public.price_rules
  for insert to authenticated
  with check (public.is_venue_owner(venue_id));

create policy price_rules_owner_update on public.price_rules
  for update to authenticated
  using (public.is_venue_owner(venue_id))
  with check (public.is_venue_owner(venue_id));

create policy price_rules_owner_delete on public.price_rules
  for delete to authenticated
  using (public.is_venue_owner(venue_id));

-- ---------------------------------------------------------------------
-- RLS policies: venue_members (read-only for API users)
-- ---------------------------------------------------------------------
create policy venue_members_team_read on public.venue_members
  for select to authenticated
  using (public.is_venue_member(venue_id));            -- see your own venue's team

-- ---------------------------------------------------------------------
-- RLS policies: bookings and booking_slots (read-only for members)
-- ---------------------------------------------------------------------
create policy bookings_member_read on public.bookings
  for select to authenticated
  using (public.is_venue_member(venue_id));

create policy booking_slots_member_read on public.booking_slots
  for select to authenticated
  using (public.is_venue_member(venue_id));
