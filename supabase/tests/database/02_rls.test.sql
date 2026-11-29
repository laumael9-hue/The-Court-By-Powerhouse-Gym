-- =====================================================================
-- Step 2 tests: Row Level Security and tenant separation.
-- We act as different people by switching role + user id:
--   anon                       = visitor, not logged in
--   authenticated + user id    = a logged-in owner/staff
-- Runs inside a transaction that is rolled back.
-- =====================================================================
begin;
select plan(37);

-- ---------------------------------------------------------------------
-- Fixture (created as the superuser, which bypasses RLS)
--   Venue A (active):   owner_a, staff_a, 2 bookings
--   Venue B (active):   owner_b, 1 booking
--   Venue C (inactive): owner_b
--   outsider: logged in, member of nothing
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-0000-0000-0000-00000000000a', 'owner_a@test'),
  ('22222222-0000-0000-0000-00000000000a', 'staff_a@test'),
  ('11111111-0000-0000-0000-00000000000b', 'owner_b@test'),
  ('99999999-0000-0000-0000-000000000000', 'outsider@test');

insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix, alert_email, is_active) values
  ('a0000000-0000-0000-0000-000000000001', 'venue-a', 'Venue A', 6, 26, 'VA', 'a@alerts.test', true),
  ('b0000000-0000-0000-0000-000000000001', 'venue-b', 'Venue B', 8, 22, 'VB', 'b@alerts.test', true),
  ('c0000000-0000-0000-0000-000000000001', 'venue-c', 'Venue C', 8, 22, 'VC', 'c@alerts.test', false);

insert into venue_members (venue_id, user_id, role) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a', 'owner'),
  ('a0000000-0000-0000-0000-000000000001', '22222222-0000-0000-0000-00000000000a', 'staff'),
  ('b0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 'owner'),
  ('c0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 'owner');

insert into courts (id, venue_id, name, is_active) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 1', true),
  ('a2000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 2', false),  -- hidden court
  ('b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Court 1', true),
  ('c1000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Court 1', true);   -- inactive venue

insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot) values
  ('a0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 18, 300),
  ('b0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 8, 22, 200),
  ('c0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 8, 22, 200);

insert into bookings (id, venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash) values
  ('00000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'VA-1', 'Ana',  '09171111111', 300, now() + interval '30 min', 'secret-hash-a1'),
  ('00000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'VA-2', 'Ben',  '09172222222', 300, now() + interval '30 min', 'secret-hash-a2'),
  ('00000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'VB-1', 'Cora', '09173333333', 200, now() + interval '30 min', 'secret-hash-b1');

insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', '2030-01-05 08:00+08', '2030-01-05 09:00+08'),
  ('00000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', '2030-01-05 09:00+08', '2030-01-05 10:00+08'),
  ('00000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', '2030-01-05 08:00+08', '2030-01-05 09:00+08');

-- Policy helpers live in a private schema, so they are not exposed as API endpoints
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('is_venue_member', 'is_venue_owner')),
  0, 'policy helper functions are not in the public (API-exposed) schema');

-- Every foreign key has an index starting with its columns (Supabase performance advisor rule)
select is(
  (select count(*)::int from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and not exists (
        select 1 from pg_index i
        where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
          and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey)),
  0, 'every foreign key has a covering index');

-- Every public table must have at least one policy (otherwise RLS = locked forever)
select is(
  (select count(*)::int from pg_tables t where t.schemaname = 'public'
     and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename)),
  0, 'every public table has at least one RLS policy');

-- =====================================================================
-- Anonymous visitor
-- =====================================================================
set local role anon;
set local request.jwt.claim.sub = '';

select is((select count(*)::int from venues), 2, 'anon sees only the 2 active venues');
select throws_ok($$select alert_email from venues$$, '42501', null, 'anon cannot read venue alert emails');
select is((select count(*)::int from courts), 2, 'anon sees active courts of active venues only (A court 1, B court 1)');
select is((select count(*)::int from price_rules), 2, 'anon sees price rules of active venues only');
select throws_ok($$select id from bookings$$,      '42501', null, 'anon cannot read bookings');
select throws_ok($$select id from booking_slots$$, '42501', null, 'anon cannot read booking slots');
select throws_ok($$select user_id from venue_members$$, '42501', null, 'anon cannot read venue members');
select throws_ok(
  $$insert into bookings (venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash)
    values ('a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'X-1', 'X', '09170000000', 1, now(), 'h')$$,
  '42501', null, 'anon cannot insert bookings directly (must use create_booking later)');
select throws_ok($$update venues set name = 'Hacked'$$, '42501', null, 'anon cannot update venues');
reset role;

-- =====================================================================
-- Owner of venue A
-- =====================================================================
set local role authenticated;
set local request.jwt.claim.sub = '11111111-0000-0000-0000-00000000000a';

select is((select count(*)::int from bookings), 2, 'owner A sees venue A''s 2 bookings');
select is((select count(*)::int from bookings where venue_id = 'b0000000-0000-0000-0000-000000000001'), 0,
  'owner A sees none of venue B''s bookings');
select is((select count(*)::int from booking_slots), 2, 'owner A sees only venue A''s slots');
select throws_ok($$select access_token_hash from bookings$$, '42501', null, 'owner A cannot read customer token hashes');
select throws_ok($$update bookings set status = 'expired' where code = 'VA-1'$$, '42501', null,
  'owner A cannot change booking status directly');
select throws_ok($$update bookings set amount = 1 where code = 'VA-1'$$, '42501', null,
  'owner A cannot change a booking''s price directly');
select is((select count(*)::int from courts), 3,
  'owner A sees its own hidden court too (A1, A2) plus B''s public court');
select is((select count(*)::int from venue_members), 2, 'owner A sees only venue A''s team (owner + staff)');
select is((select count(*)::int from venues), 2, 'owner A does not see inactive venue C');
select ok(private.is_venue_member('a0000000-0000-0000-0000-000000000001'), 'is_venue_member: owner A is in venue A');
select ok(not private.is_venue_member('b0000000-0000-0000-0000-000000000001'), 'is_venue_member: owner A is not in venue B');

-- Settings: owner A can edit own venue, not B
update venues set hold_minutes = 20 where id = 'a0000000-0000-0000-0000-000000000001';
update venues set hold_minutes = 59 where id = 'b0000000-0000-0000-0000-000000000001';  -- silently filtered by RLS
select throws_ok($$update venues set slug = 'stolen' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'owner cannot change the venue slug (platform-managed)');
select lives_ok(
  $$insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot)
    values ('a0000000-0000-0000-0000-000000000001', '{0,6}', 18, 26, 350)$$,
  'owner A can add a price rule to venue A');
select throws_ok(
  $$insert into courts (venue_id, name) values ('b0000000-0000-0000-0000-000000000001', 'Sneaky court')$$,
  '42501', null, 'owner A cannot add a court to venue B');
select throws_ok(
  $$insert into venue_members (venue_id, user_id, role)
    values ('b0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a', 'owner')$$,
  '42501', null, 'owner A cannot make itself a member of venue B');
select is(public.get_venue_alert_email('a0000000-0000-0000-0000-000000000001'), 'a@alerts.test',
  'owner A can read its own alert email through the helper function');
select is(public.get_venue_alert_email('b0000000-0000-0000-0000-000000000001'), null,
  'owner A gets nothing for venue B''s alert email');
reset role;

select is((select hold_minutes from venues where id = 'a0000000-0000-0000-0000-000000000001'), 20,
  'owner A''s edit to venue A was saved');
select is((select hold_minutes from venues where id = 'b0000000-0000-0000-0000-000000000001'), 30,
  'owner A''s edit to venue B was blocked (still 30)');

-- =====================================================================
-- Staff of venue A
-- =====================================================================
set local role authenticated;
set local request.jwt.claim.sub = '22222222-0000-0000-0000-00000000000a';

select is((select count(*)::int from bookings), 2, 'staff A sees venue A''s bookings');
update venues set hold_minutes = 45 where id = 'a0000000-0000-0000-0000-000000000001';  -- owner-only: filtered
select throws_ok(
  $$insert into courts (venue_id, name) values ('a0000000-0000-0000-0000-000000000001', 'Staff court')$$,
  '42501', null, 'staff cannot add courts (owner-only setting)');
reset role;

select is((select hold_minutes from venues where id = 'a0000000-0000-0000-0000-000000000001'), 20,
  'staff edit to venue settings was blocked (still 20)');

-- =====================================================================
-- Owner of venues B and C
-- =====================================================================
set local role authenticated;
set local request.jwt.claim.sub = '11111111-0000-0000-0000-00000000000b';

select is((select count(*)::int from venues), 3, 'owner B sees both active venues plus its own inactive venue C');
select is((select count(*)::int from bookings), 1, 'owner B sees only venue B''s booking');
reset role;

-- =====================================================================
-- Logged in, but member of nothing
-- =====================================================================
set local role authenticated;
set local request.jwt.claim.sub = '99999999-0000-0000-0000-000000000000';

select is((select count(*)::int from bookings) + (select count(*)::int from booking_slots)
          + (select count(*)::int from venue_members), 0,
  'outsider sees no bookings, slots or team members');
reset role;

select * from finish();
rollback;
