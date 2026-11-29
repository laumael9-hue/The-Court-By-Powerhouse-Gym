-- =====================================================================
-- Step 8 tests: release_hold, get_booking_status_by_code, and
-- create_booking locked to the server (the create-booking Edge Function).
-- =====================================================================
begin;
select plan(14);

insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix, payment_qr_path) values
  ('a0000000-0000-0000-0000-000000000001', 'flow-a', 'Flow A', 6, 22, 'FA', 'a0000000-0000-0000-0000-000000000001/qr.png');
insert into courts (id, venue_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 1');
insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot) values
  ('a0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 22, 300);

create temp table bk as
  select 'one' as k, * from public.create_booking('flow-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 10:00+08']::timestamptz[], 'Ana', '09173000001')
  union all
  select 'two', * from public.create_booking('flow-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 11:00+08']::timestamptz[], 'Ben', '09173000002');
grant select on bk to anon, authenticated;
create function pg_temp.f(p_key text, p_col text) returns text language plpgsql as $$
declare r text; begin execute format('select %I::text from bk where k = %L', p_col, p_key) into r; return r; end $$;

-- ---------------------------------------------------------------------
-- create_booking is server-only now (bots can't skip the Turnstile check)
-- ---------------------------------------------------------------------
set local role anon;
select throws_ok($$select * from public.create_booking('flow-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 12:00+08']::timestamptz[], 'Bot', '09173000009')$$,
  '42501', null, 'visitors cannot call create_booking directly');
reset role;
set local role authenticated;
select throws_ok($$select * from public.create_booking('flow-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 12:00+08']::timestamptz[], 'Bot', '09173000009')$$,
  '42501', null, 'logged-in users cannot call create_booking directly either');
reset role;
set local role service_role;
select lives_ok($$select * from public.create_booking('flow-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 13:00+08']::timestamptz[], 'Server', '09173000010')$$,
  'the server (create-booking Edge Function) can create bookings');
reset role;

-- ---------------------------------------------------------------------
-- get_booking_status_by_code: what /b/{code}?t={token} shows
-- ---------------------------------------------------------------------
set local role anon;
select is((select status from public.get_booking_status_by_code(pg_temp.f('one', 'code'), pg_temp.f('one', 'access_token'))),
  'held', 'customer opens their link by code + token');
select is((select booking_id::text from public.get_booking_status_by_code(lower(pg_temp.f('one', 'code')), pg_temp.f('one', 'access_token'))),
  pg_temp.f('one', 'booking_id'), 'code works in lowercase too, and returns the booking id (needed for the upload)');
select is((select payment_qr_path from public.get_booking_status_by_code(pg_temp.f('one', 'code'), pg_temp.f('one', 'access_token'))),
  'a0000000-0000-0000-0000-000000000001/qr.png', 'it includes the venue''s payment QR code');
select throws_ok(format($$select * from public.get_booking_status_by_code(%L, 'wrong')$$, pg_temp.f('one', 'code')),
  'CB006', null, 'right code, wrong token: refused');
select throws_ok($$select * from public.get_booking_status_by_code('FA-ZZZZ', 'whatever')$$,
  'CB006', null, 'unknown code: same refusal');
select throws_ok(format($$select * from public.get_booking_status_by_code(%L, %L)$$, pg_temp.f('one', 'code'), pg_temp.f('two', 'access_token')),
  'CB006', null, 'another booking''s token does not open this booking');

-- ---------------------------------------------------------------------
-- release_hold: "I changed my mind" frees the slot right away
-- ---------------------------------------------------------------------
select throws_ok(format($$select public.release_hold(%L, 'wrong')$$, pg_temp.f('one', 'booking_id')),
  'CB006', null, 'release with a wrong token: refused');
select is((select status from public.release_hold(pg_temp.f('one', 'booking_id')::uuid, pg_temp.f('one', 'access_token'))),
  'expired', 'customer releases their hold');
select throws_ok(format($$select public.release_hold(%L, %L)$$, pg_temp.f('one', 'booking_id'), pg_temp.f('one', 'access_token')),
  'CB012', null, 'releasing twice: refused');
reset role;
select is((select bool_or(is_active) from booking_slots where booking_id = pg_temp.f('one', 'booking_id')::uuid), false,
  'the released slot is freed');
select is((select count(*)::int from public.get_availability('flow-a', '2030-01-07') where starts_at = '2030-01-07 10:00+08'), 0,
  '10 AM shows as available again');

select * from finish();
rollback;
