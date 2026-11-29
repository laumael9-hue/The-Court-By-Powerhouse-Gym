-- =====================================================================
-- Step 2b: fixes from the Supabase security + performance advisors.
--   1. Move policy helpers out of the API-exposed "public" schema.
--   2. One SELECT policy per role per table (faster than two permissive ones).
--   3. Indexes covering every foreign key.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Private schema for helpers. Supabase's API only exposes "public",
--    so functions here can be used by policies but not called as /rpc/...
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;           -- visitors get nothing here
grant usage on schema private to authenticated;           -- policies run as the logged-in user

-- Moving keeps the same function, so existing policies keep working
-- (policies point at the function itself, not at its name).
alter function public.is_venue_member(uuid) set schema private;
alter function public.is_venue_owner(uuid)  set schema private;

-- get_venue_alert_email names is_venue_member in its body, so rebuild it.
create or replace function public.get_venue_alert_email(p_venue_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select v.alert_email from public.venues v
  where v.id = p_venue_id
    and private.is_venue_member(v.id);         -- non-members get null
$$;
revoke execute on function public.get_venue_alert_email(uuid) from public, anon;
grant  execute on function public.get_venue_alert_email(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Merge the two SELECT policies per table into one per role.
--    anon:          public rows only
--    authenticated: public rows OR rows of a venue they belong to
-- ---------------------------------------------------------------------
drop policy venues_public_read on public.venues;
drop policy venues_member_read on public.venues;
create policy venues_read_anon on public.venues
  for select to anon
  using (is_active);
create policy venues_read_authenticated on public.venues
  for select to authenticated
  using (is_active or private.is_venue_member(id));

drop policy courts_public_read on public.courts;
drop policy courts_member_read on public.courts;
create policy courts_read_anon on public.courts
  for select to anon
  using (is_active and exists (select 1 from public.venues v where v.id = venue_id and v.is_active));
create policy courts_read_authenticated on public.courts
  for select to authenticated
  using ((is_active and exists (select 1 from public.venues v where v.id = venue_id and v.is_active))
         or private.is_venue_member(venue_id));

drop policy price_rules_public_read on public.price_rules;
drop policy price_rules_member_read on public.price_rules;
create policy price_rules_read_anon on public.price_rules
  for select to anon
  using (exists (select 1 from public.venues v where v.id = venue_id and v.is_active));
create policy price_rules_read_authenticated on public.price_rules
  for select to authenticated
  using (exists (select 1 from public.venues v where v.id = venue_id and v.is_active)
         or private.is_venue_member(venue_id));

-- ---------------------------------------------------------------------
-- 3. Indexes that cover each foreign key (speeds up joins and deletes)
-- ---------------------------------------------------------------------
-- booking_slots(booking_id, venue_id, court_id) replaces the booking_id-only index
drop index if exists public.booking_slots_booking_idx;
create index booking_slots_booking_fk_idx on public.booking_slots (booking_id, venue_id, court_id);
create index bookings_court_fk_idx        on public.bookings (court_id, venue_id);
create index bookings_decided_by_idx      on public.bookings (decided_by);
create index price_rules_court_fk_idx     on public.price_rules (court_id, venue_id);
