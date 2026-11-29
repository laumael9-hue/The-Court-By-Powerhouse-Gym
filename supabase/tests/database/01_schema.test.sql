-- =====================================================================
-- Step 1 tests: schema, constraints and the rules the database enforces
-- on its own (no RPCs yet). Runs inside a transaction that is rolled back.
-- =====================================================================
begin;
select plan(33);

-- ---------------------------------------------------------------------
-- Tables exist and Row Level Security is switched on for every one
-- ---------------------------------------------------------------------
select has_table('public', t, t || ' table exists')
from unnest(array['venues','venue_members','courts','price_rules','bookings','booking_slots']) as t;

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0,
  'RLS is enabled on every public table'
);

-- ---------------------------------------------------------------------
-- Fixture: venue A (open past midnight) with 2 courts, venue B with 1 court
-- ---------------------------------------------------------------------
insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix) values
  ('a0000000-0000-0000-0000-000000000001', 'venue-a', 'Venue A', 6, 26, 'VA'),
  ('b0000000-0000-0000-0000-000000000001', 'venue-b', 'Venue B', 8, 22, 'VB');
insert into courts (id, venue_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 1'),
  ('a2000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 2'),
  ('b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Court 1');

-- ---------------------------------------------------------------------
-- Venue rules
-- ---------------------------------------------------------------------
select is((select hold_minutes from venues where slug = 'venue-a'), 30, 'hold_minutes defaults to 30');
select is((select timezone from venues where slug = 'venue-a'), 'Asia/Manila', 'timezone defaults to Asia/Manila');
select throws_ok(
  $$insert into venues (slug, name, open_hour, close_hour, booking_code_prefix, hold_minutes) values ('x', 'X', 6, 22, 'XX', 10)$$,
  '23514', null, 'hold_minutes below 15 is refused');
select throws_ok(
  $$insert into venues (slug, name, open_hour, close_hour, booking_code_prefix) values ('y', 'Y', 10, 9, 'YY')$$,
  '23514', null, 'close_hour before open_hour is refused');
select throws_ok(
  $$insert into venues (slug, name, open_hour, close_hour, booking_code_prefix) values ('Bad Slug', 'Z', 6, 22, 'ZZ')$$,
  '23514', null, 'slug must be lowercase letters, numbers and dashes');

-- ---------------------------------------------------------------------
-- Price rules: a court from another venue can't be used
-- ---------------------------------------------------------------------
select lives_ok(
  $$insert into price_rules (venue_id, court_id, days_of_week, start_hour, end_hour, price_per_slot, member_price_per_slot)
    values ('a0000000-0000-0000-0000-000000000001', null, '{0,1,2,3,4,5,6}', 6, 18, 300, 250)$$,
  'all-courts price rule with member price is accepted');
select throws_ok(
  $$insert into price_rules (venue_id, court_id, days_of_week, start_hour, end_hour, price_per_slot)
    values ('a0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', '{1}', 6, 18, 300)$$,
  '23503', null, 'price rule cannot point at another venue''s court');
select throws_ok(
  $$insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot)
    values ('a0000000-0000-0000-0000-000000000001', '{7}', 6, 18, 300)$$,
  '23514', null, 'day of week must be 0 (Sunday) to 6 (Saturday)');

-- ---------------------------------------------------------------------
-- Bookings: phone normalization, member ID, tenant integrity, start status
-- ---------------------------------------------------------------------
-- Helper: create a held booking quickly. Columns not listed use defaults.
insert into bookings (id, venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash)
values ('00000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
        'VA-0001', 'Juan', '0917 123 4567', 350, now() + interval '30 minutes', 'hash1');

select is((select customer_phone from bookings where code = 'VA-0001'), '+639171234567',
  'PH mobile 0917 123 4567 is stored as +639171234567');
select is((select status from bookings where code = 'VA-0001'), 'held', 'new bookings start as held');

select throws_ok(
  $$insert into bookings (venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash)
    values ('a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'VA-0002', 'X', '12345', 300, now(), 'h')$$,
  '22023', null, 'non-PH-mobile phone number is refused');
select throws_ok(
  $$insert into bookings (venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash, is_member)
    values ('a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'VA-0003', 'X', '09171234567', 250, now(), 'h', true)$$,
  '23514', null, 'member booking without a member ID is refused');
select throws_ok(
  $$insert into bookings (venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash)
    values ('a0000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'VA-0004', 'X', '09171234567', 300, now(), 'h')$$,
  '23503', null, 'booking at venue A cannot use a court from venue B');
select throws_ok(
  $$insert into bookings (venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash, status)
    values ('a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'VA-0005', 'X', '09171234567', 300, now(), 'h', 'approved')$$,
  'P0001', null, 'a booking cannot be created already approved');

-- ---------------------------------------------------------------------
-- Double booking: overlapping active slots on the same court are refused
-- ---------------------------------------------------------------------
insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
   '2030-01-05 18:00+08', '2030-01-05 19:00+08');

insert into bookings (id, venue_id, court_id, code, customer_name, customer_phone, amount, hold_expires_at, access_token_hash)
values ('00000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
        'VA-0006', 'Maria', '+639181234567', 350, now() + interval '30 minutes', 'hash2');

select throws_ok(
  $$insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
    ('00000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
     '2030-01-05 18:00+08', '2030-01-05 19:00+08')$$,
  '23P01', null, 'same court, same hour: second booking is refused');
select throws_ok(
  $$insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
    ('00000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
     '2030-01-05 18:30+08', '2030-01-05 19:30+08')$$,
  '23P01', null, 'same court, partly overlapping 30-minute shift: refused');
select lives_ok(
  $$insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
    ('00000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
     '2030-01-05 19:00+08', '2030-01-05 20:00+08')$$,
  'back-to-back slot (19:00 right after 18:00-19:00) is allowed');

-- ---------------------------------------------------------------------
-- Status moves: only the allowed ones, with the required data
-- ---------------------------------------------------------------------
select throws_ok(
  $$update bookings set status = 'approved' where code = 'VA-0001'$$,
  'P0001', null, 'held -> approved is not an allowed move');
select throws_ok(
  $$update bookings set status = 'awaiting_approval' where code = 'VA-0001'$$,
  '23514', null, 'awaiting_approval needs a reference number and receipt');

update bookings set status = 'awaiting_approval', reference_no = 'GC 1234 5678',
  receipt_path = 'a0000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-0000000000b1/r.jpg', submitted_at = now()
where code = 'VA-0001';

-- Same reference with different spacing/case at the same venue is refused
select throws_ok(
  $$update bookings set status = 'awaiting_approval', reference_no = 'gc12345678',
      receipt_path = 'a0000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-0000000000b2/r.jpg'
    where code = 'VA-0006'$$,
  '23505', null, 'the same reference number cannot be reused at one venue');

select throws_ok(
  $$update bookings set status = 'rejected' where code = 'VA-0001'$$,
  '23514', null, 'rejecting without a reason is refused');

update bookings set status = 'rejected', reject_reason = 'Amount does not match', decided_at = now() where code = 'VA-0001';

select is(
  (select bool_or(is_active) from booking_slots where booking_id = '00000000-0000-0000-0000-0000000000b1'),
  false, 'rejecting a booking frees its slots in the same transaction');
select lives_ok(
  $$insert into booking_slots (booking_id, venue_id, court_id, starts_at, ends_at) values
    ('00000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
     '2030-01-05 18:00+08', '2030-01-05 19:00+08')$$,
  'after rejection, the freed 18:00 slot can be booked again');
select throws_ok(
  $$update booking_slots set is_active = true where booking_id = '00000000-0000-0000-0000-0000000000b1'$$,
  'P0001', null, 'a freed slot cannot be switched back on');
select throws_ok(
  $$update bookings set status = 'approved' where code = 'VA-0001'$$,
  'P0001', null, 'rejected is final: rejected -> approved is refused');

-- Once the first booking is rejected, its reference number is free to use
select lives_ok(
  $$update bookings set status = 'awaiting_approval', reference_no = 'gc12345678',
      receipt_path = 'a0000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-0000000000b2/r.jpg', submitted_at = now()
    where code = 'VA-0006'$$,
  'a reference from a rejected booking can be used by another booking');

select * from finish();
rollback;
