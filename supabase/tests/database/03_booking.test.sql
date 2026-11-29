-- =====================================================================
-- Step 3 tests: create_booking, get_availability, expire_holds, pg_cron.
-- (The true parallel race test lives in scripts/db-concurrency-test.sh.)
-- Dates are in 2030 so they are always "in the future".
-- 2030-01-07 is a Monday (day 1). Venue clock: Asia/Manila (+08).
-- =====================================================================
begin;
select plan(46);

-- ---------------------------------------------------------------------
-- Fixture: "The Court" open 6 AM to 2 AM (26), 60-min slots, 30-min holds
-- ---------------------------------------------------------------------
insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix) values
  ('d0000000-0000-0000-0000-000000000001', 'the-court', 'The Court', 6, 26, 'TC'),
  ('f0000000-0000-0000-0000-000000000001', 'no-prices', 'No Prices', 8, 22, 'NP');
insert into courts (id, venue_id, name, is_active) values
  ('d1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Court 1', true),
  ('d2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Court 2', false), -- hidden
  ('d3000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Court 3', true),  -- has own price
  ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'Court 1', true);
insert into price_rules (venue_id, court_id, days_of_week, start_hour, end_hour, price_per_slot, member_price_per_slot) values
  ('d0000000-0000-0000-0000-000000000001', null, '{0,1,2,3,4,5,6}', 6, 18, 300, 250),   -- day
  ('d0000000-0000-0000-0000-000000000001', null, '{0,1,2,3,4,5,6}', 18, 26, 350, 250),  -- night, incl. 12-2 AM
  ('d0000000-0000-0000-0000-000000000001', 'd3000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 18, 280, null);  -- court 3 special

-- Small helper: call create_booking and return just the error code (or 'ok').
create function pg_temp.try_book(p_court uuid, p_starts timestamptz[], p_phone text,
                                 p_slug text default 'the-court', p_member boolean default false, p_member_id text default null)
returns text language plpgsql as $$
begin
  perform public.create_booking(p_slug, p_court, p_starts, 'Tester', p_phone, null, p_member, p_member_id);
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- ---------------------------------------------------------------------
-- Happy path: one day slot
-- ---------------------------------------------------------------------
create temp table b1 as
  select * from public.create_booking('the-court', 'd1000000-0000-0000-0000-000000000001',
    array['2030-01-07 10:00+08']::timestamptz[], 'Juan Dela Cruz', '0917 111 0001', 'juan@test.ph');

select is((select amount from b1), 300.00::numeric, 'day slot costs 300 (from price_rules, server-side)');
select matches((select code from b1), '^TC-[2-9A-HJ-NP-Z]{4}$', 'booking code looks like TC-7K2Q (no 0/O/1/I)');
select is((select hold_expires_at from b1), now() + interval '30 minutes', 'hold lasts the venue''s 30 minutes');
select matches((select access_token from b1), '^[0-9a-f]{64}$', 'a 64-character private token is returned once');
select is((select status from bookings where id = (select booking_id from b1)), 'held', 'booking starts as held');
select is((select access_token_hash from bookings where id = (select booking_id from b1)),
          encode(sha256(convert_to((select access_token from b1), 'UTF8')), 'hex'),
          'only the SHA-256 hash of the token is stored');
select isnt((select access_token_hash from bookings where id = (select booking_id from b1)),
            (select access_token from b1), 'the plain token is never stored');
select is((select customer_phone from bookings where id = (select booking_id from b1)), '+639171110001',
          'phone is normalized to +63 format');
select is((select count(*)::int from booking_slots where booking_id = (select booking_id from b1)), 1,
          'one slot row is created');

-- ---------------------------------------------------------------------
-- Pricing
-- ---------------------------------------------------------------------
select is((select amount from public.create_booking('the-court', 'd1000000-0000-0000-0000-000000000001',
  array['2030-01-07 19:00+08']::timestamptz[], 'N', '09171110002')), 350.00::numeric, 'night slot (7 PM) costs 350');
select is((select amount from public.create_booking('the-court', 'd1000000-0000-0000-0000-000000000001',
  array['2030-01-08 01:00+08']::timestamptz[], 'Late', '09171110003')), 350.00::numeric,
  '1 AM slot belongs to Monday night and costs the night rate');
select is((select amount from public.create_booking('the-court', 'd1000000-0000-0000-0000-000000000001',
  array['2030-01-07 17:00+08', '2030-01-07 18:00+08']::timestamptz[], 'Two', '09171110004')), 650.00::numeric,
  '5 PM + 6 PM back-to-back = 300 + 350 = 650');
select is((select amount from public.create_booking('the-court', 'd1000000-0000-0000-0000-000000000001',
  array['2030-01-07 08:00+08']::timestamptz[], 'Mem', '09171110005', null, true, 'PH-12345')), 250.00::numeric,
  'gym member pays the member rate (250)');
select is((select is_member from bookings where customer_phone = '+639171110005'), true, 'member flag is saved');
select is((select amount from public.create_booking('the-court', 'd3000000-0000-0000-0000-000000000001',
  array['2030-01-07 10:00+08']::timestamptz[], 'C3', '09171110006')), 280.00::numeric,
  'a court-specific price rule beats the all-courts rule');
select is((select amount from public.create_booking('the-court', 'd3000000-0000-0000-0000-000000000001',
  array['2030-01-07 11:00+08']::timestamptz[], 'C3m', '09171110007', null, true, 'PH-9')), 280.00::numeric,
  'member on a rule with no member price pays the regular price');
select is(pg_temp.try_book('f1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[],
  '09171110008', 'no-prices'), 'CB005', 'no matching price rule: refused, never ₱0');
select ok(not exists (
  select 1 from pg_proc p, unnest(p.proargnames, p.proargmodes::text[]) as a(arg, mode)
  where p.proname = 'create_booking' and p.pronamespace = 'public'::regnamespace
    and a.mode in ('i', 'b', 'v')                 -- inputs only ('t' = returned column)
    and a.arg ilike '%amount%'),
  'create_booking has no amount input: clients cannot send a price');

-- ---------------------------------------------------------------------
-- Slot validation (CB002)
-- ---------------------------------------------------------------------
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-08 02:00+08']::timestamptz[], '09170000001'),
  'CB002', '2 AM slot would end at 3 AM, after closing: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 05:00+08']::timestamptz[], '09170000001'),
  'CB002', '5 AM is before opening: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 10:30+08']::timestamptz[], '09170000001'),
  'CB002', '10:30 is not on the hourly grid: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2020-01-06 10:00+08']::timestamptz[], '09170000001'),
  'CB002', 'a slot in the past: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001',
  array['2030-01-07 12:00+08', '2030-01-07 14:00+08']::timestamptz[], '09170000001'),
  'CB002', 'slots with a gap (12 PM and 2 PM): refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001',
  array['2030-01-07 12:00+08', '2030-01-07 12:00+08']::timestamptz[], '09170000001'),
  'CB002', 'the same slot twice: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001',
  array['2030-01-09 06:00+08','2030-01-09 07:00+08','2030-01-09 08:00+08','2030-01-09 09:00+08','2030-01-09 10:00+08']::timestamptz[],
  '09170000001'), 'CB002', '5 slots in one booking: refused (max 4)');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array[]::timestamptz[], '09170000001'),
  'CB002', 'no slots at all: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001',
  array['2030-01-09 13:00+08','2030-01-09 12:00+08']::timestamptz[], '09170000002'),
  'ok', 'consecutive slots given out of order are accepted (sorted server-side)');

-- ---------------------------------------------------------------------
-- Venue / court checks (CB003)
-- ---------------------------------------------------------------------
select is(pg_temp.try_book('d2000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000003'),
  'CB003', 'inactive court: refused');
select is(pg_temp.try_book('f1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000003'),
  'CB003', 'court from another venue: refused');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000003', 'nope'),
  'CB003', 'unknown venue: refused');

-- ---------------------------------------------------------------------
-- Double booking and the 2-holds-per-phone rule
-- ---------------------------------------------------------------------
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000004'),
  'CB001', 'the 10 AM slot is already held: "slot taken"');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-10 06:00+08']::timestamptz[], '09175550000'), 'ok', 'phone X: 1st hold ok');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-10 07:00+08']::timestamptz[], '09175550000'), 'ok', 'phone X: 2nd hold ok');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-10 08:00+08']::timestamptz[], '+639175550000'),
  'CB004', 'phone X: 3rd hold refused, even written as +63');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-10 09:00+08']::timestamptz[], '12345'),
  '22023', 'invalid phone number: refused');

-- ---------------------------------------------------------------------
-- Expiry: expire_holds() and create_booking's own cleanup
-- ---------------------------------------------------------------------
update bookings set hold_expires_at = now() - interval '1 minute' where id = (select booking_id from b1);  -- pretend 31 min passed
select is(public.expire_holds(), 1, 'expire_holds() expires exactly the one overdue hold');
select is((select status from bookings where id = (select booking_id from b1)), 'expired', 'overdue hold is now expired');
select is((select is_active from booking_slots where booking_id = (select booking_id from b1)), false, 'its slot is freed');
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000005'),
  'ok', 'the freed 10 AM slot can be booked again');

-- create_booking cleans up stale holds itself, even if the cron job hasn't run yet
update bookings set hold_expires_at = now() - interval '1 minute' where customer_phone = '+639170000005';
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], '09170000006'),
  'ok', 'a stale hold is expired by create_booking before checking availability');

-- ---------------------------------------------------------------------
-- get_availability: taken slots for one business day, no customer data
-- ---------------------------------------------------------------------
select is((select count(*)::int from public.get_availability('the-court', '2030-01-07')
           where court_id = 'd1000000-0000-0000-0000-000000000001'), 6,
  'Monday on court 1: 8, 10, 5 PM, 6 PM, 7 PM and the 1 AM slot after midnight are taken');
select ok(not exists (select 1 from public.get_availability('the-court', '2030-01-07')
                      where starts_at = '2030-01-08 01:00+08' and court_id <> 'd1000000-0000-0000-0000-000000000001'),
  'availability is reported per court');
select is(
  (select array_agg(a.n order by a.o) from pg_proc p,
     unnest(p.proargnames, p.proargmodes::text[]) with ordinality as a(n, m, o)
   where p.proname = 'get_availability' and p.pronamespace = 'public'::regnamespace and a.m = 't'),
  array['court_id', 'starts_at', 'ends_at'],
  'get_availability returns only court and times: no names, phones or codes');

-- ---------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------
set local role anon;
select is(pg_temp.try_book('d1000000-0000-0000-0000-000000000001', array['2030-01-11 10:00+08']::timestamptz[], '09170000007'),
  '42501', 'since step 8, visitors cannot call create_booking directly (only the create-booking Edge Function can)');
select throws_ok($$select public.expire_holds()$$, '42501', null, 'a visitor cannot run expire_holds()');
reset role;

select is((select count(*)::int from cron.job where jobname = 'expire-holds' and schedule = '* * * * *'), 1,
  'pg_cron runs expire-holds every minute');

select * from finish();
rollback;
