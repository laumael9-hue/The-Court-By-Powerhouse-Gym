-- =====================================================================
-- Step 5 tests: decide_booking, cancel_booking, add_venue_member.
-- =====================================================================
begin;
select plan(31);

-- ---------------------------------------------------------------------
-- Fixture: venue A (owner + staff), venue B (owner); 4 bookings at A
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-0000-0000-0000-00000000000a', 'owner_a@test'),
  ('22222222-0000-0000-0000-00000000000a', 'staff_a@test'),
  ('11111111-0000-0000-0000-00000000000b', 'owner_b@test'),
  ('33333333-0000-0000-0000-000000000000', 'new_owner@test');
insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix) values
  ('a0000000-0000-0000-0000-000000000001', 'dec-a', 'Decide A', 6, 22, 'DA'),
  ('b0000000-0000-0000-0000-000000000001', 'dec-b', 'Decide B', 6, 22, 'DB');
insert into venue_members (venue_id, user_id, role) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a', 'owner'),
  ('a0000000-0000-0000-0000-000000000001', '22222222-0000-0000-0000-00000000000a', 'staff'),
  ('b0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 'owner');
insert into courts (id, venue_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 1');
insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot) values
  ('a0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 22, 300);

create temp table bk as
  select 'paid1' as k, * from public.create_booking('dec-a', 'a1000000-0000-0000-0000-000000000001', array['2030-01-07 08:00+08']::timestamptz[], 'P1', '09172000001')
  union all select 'paid2', * from public.create_booking('dec-a', 'a1000000-0000-0000-0000-000000000001', array['2030-01-07 09:00+08']::timestamptz[], 'P2', '09172000002')
  union all select 'paid3', * from public.create_booking('dec-a', 'a1000000-0000-0000-0000-000000000001', array['2030-01-07 10:00+08']::timestamptz[], 'P3', '09172000003')
  union all select 'held',  * from public.create_booking('dec-a', 'a1000000-0000-0000-0000-000000000001', array['2030-01-07 11:00+08']::timestamptz[], 'H',  '09172000004');
grant select on bk to anon, authenticated;

-- Three of them submit receipts (as the Edge Function would)
select public.submit_receipt(booking_id, access_token, 'REF ' || k,
       'a0000000-0000-0000-0000-000000000001/' || booking_id || '/r.jpg')
from bk where k like 'paid%';

create function pg_temp.id(p_key text) returns uuid language sql as $$ select booking_id from bk where k = p_key $$;
create function pg_temp.as_user(p_uid text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
end $$;
-- Call decide/cancel as the current role; return 'ok' or the error code
create function pg_temp.try_decide(p_key text, p_decision text, p_reason text default null) returns text language plpgsql as $$
begin perform public.decide_booking(pg_temp.id(p_key), p_decision, p_reason); return 'ok';
exception when others then return sqlstate; end $$;
create function pg_temp.try_cancel(p_key text, p_reason text default null) returns text language plpgsql as $$
begin perform public.cancel_booking(pg_temp.id(p_key), p_reason); return 'ok';
exception when others then return sqlstate; end $$;

-- ---------------------------------------------------------------------
-- Who may decide
-- ---------------------------------------------------------------------
set local role anon;
select throws_ok(format($$select public.decide_booking(%L, 'approve')$$, pg_temp.id('paid1')), '42501', null,
  'visitors cannot approve bookings');
reset role;

select pg_temp.as_user('11111111-0000-0000-0000-00000000000b');   -- owner of venue B
select is(pg_temp.try_decide('paid1', 'approve'), 'CB006', 'owner of venue B cannot approve venue A''s booking');
select is(pg_temp.try_cancel('paid1', 'nope'), 'CB006', 'owner of venue B cannot cancel venue A''s booking');
reset role;
select is((select status from bookings where id = pg_temp.id('paid1')), 'awaiting_approval', '...and the booking is untouched');

-- ---------------------------------------------------------------------
-- Approve
-- ---------------------------------------------------------------------
select pg_temp.as_user('11111111-0000-0000-0000-00000000000a');   -- owner of venue A
select is((select status from public.decide_booking(pg_temp.id('paid1'), 'approve')), 'approved', 'owner A approves a paid booking');
select is(pg_temp.try_decide('paid1', 'approve'), 'CB012', 'approving twice is refused');
select is(pg_temp.try_decide('paid1', 'reject', 'changed my mind'), 'CB012', 'an approved booking cannot be rejected');
select is(pg_temp.try_decide('held', 'approve'), 'CB012', 'a booking without a receipt cannot be approved');
select is(pg_temp.try_decide('paid2', 'maybe'), 'CB014', 'unknown decision word is refused');
select is((select decided_by::text || '|' || (decided_at = now())::text from bookings where id = pg_temp.id('paid1')),
  '11111111-0000-0000-0000-00000000000a|true', 'who approved and when is recorded (visible to the team)');
reset role;

-- ---------------------------------------------------------------------
-- Reject (staff can do it too)
-- ---------------------------------------------------------------------
select pg_temp.as_user('22222222-0000-0000-0000-00000000000a');   -- staff of venue A
select is(pg_temp.try_decide('paid2', 'reject'), 'CB013', 'rejecting without a reason is refused');
select is(pg_temp.try_decide('paid2', 'reject', '   '), 'CB013', 'a blank reason is refused');
select is((select status from public.decide_booking(pg_temp.id('paid2'), 'reject', 'Paid ₱200, booking costs ₱300')),
  'rejected', 'staff A rejects with a reason');
reset role;
select is((select reject_reason from bookings where id = pg_temp.id('paid2')), 'Paid ₱200, booking costs ₱300', 'the reason is saved');
select is((select bool_or(is_active) from booking_slots where booking_id = pg_temp.id('paid2')), false, 'rejecting frees the slot');
select is((select status from public.get_booking_status(pg_temp.id('paid2'), (select access_token from bk where k = 'paid2'))),
  'rejected', 'the customer''s private link shows rejected');
select is((select reject_reason from public.get_booking_status(pg_temp.id('paid2'), (select access_token from bk where k = 'paid2'))),
  'Paid ₱200, booking costs ₱300', '...with the reason');

-- ---------------------------------------------------------------------
-- Cancel (only approved bookings)
-- ---------------------------------------------------------------------
select pg_temp.as_user('11111111-0000-0000-0000-00000000000a');
select is(pg_temp.try_cancel('paid1'), 'CB013', 'cancelling without a reason is refused');
select is(pg_temp.try_cancel('paid3', 'rain'), 'CB012', 'a booking awaiting approval cannot be cancelled (approve or reject it)');
select is(pg_temp.try_cancel('paid2', 'rain'), 'CB012', 'a rejected booking cannot be cancelled');
select is((select status from public.cancel_booking(pg_temp.id('paid1'), 'Court closed for repairs')), 'cancelled',
  'owner A cancels an approved booking with a reason');
select is(pg_temp.try_cancel('paid1', 'again'), 'CB012', 'cancelling twice is refused');
reset role;
select is((select cancel_reason || '|' || cancelled_by::text || '|' || (cancelled_at = now())::text from bookings where id = pg_temp.id('paid1')),
  'Court closed for repairs|11111111-0000-0000-0000-00000000000a|true', 'reason, who and when are recorded');
select is((select bool_or(is_active) from booking_slots where booking_id = pg_temp.id('paid1')), false, 'cancelling frees the slot');
select is((select cancel_reason from public.get_booking_status(pg_temp.id('paid1'), (select access_token from bk where k = 'paid1'))),
  'Court closed for repairs', 'the customer''s private link shows the cancellation reason');
select is((select amount from public.create_booking('dec-a', 'a1000000-0000-0000-0000-000000000001',
            array['2030-01-07 08:00+08']::timestamptz[], 'Next', '09172000009')), 300.00::numeric,
  'the cancelled 8 AM slot can be booked again');

-- ---------------------------------------------------------------------
-- Platform admin: attach an account to a venue
-- ---------------------------------------------------------------------
select lives_ok($$select private.add_venue_member('dec-b', 'NEW_owner@test', 'owner')$$,
  'admin adds an owner to venue B by email (case-insensitive)');
select is((select role from venue_members where user_id = '33333333-0000-0000-0000-000000000000'), 'owner', 'the new owner is a member of venue B');
select throws_ok($$select private.add_venue_member('dec-b', 'nobody@test', 'staff')$$, 'P0002', null,
  'unknown email: clear error (the person must have an account first)');
select pg_temp.as_user('11111111-0000-0000-0000-00000000000a');
select throws_ok($$select private.add_venue_member('dec-a', 'owner_b@test', 'owner')$$, '42501', null,
  'a venue owner cannot use the admin tool');
reset role;
set local role anon;
select throws_ok($$select private.add_venue_member('dec-a', 'owner_b@test', 'owner')$$, '42501', null,
  'visitors cannot use the admin tool');
reset role;

select * from finish();
rollback;
