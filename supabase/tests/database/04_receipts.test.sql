-- =====================================================================
-- Step 4 tests: submit_receipt, get_booking_status, storage buckets and
-- storage policies. (The upload-receipt Edge Function has its own Deno tests.)
-- =====================================================================
begin;
select plan(34);

-- ---------------------------------------------------------------------
-- Fixture: venue A (owner + staff) and venue B (owner), one court each
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-0000-0000-0000-00000000000a', 'owner_a@test'),
  ('22222222-0000-0000-0000-00000000000a', 'staff_a@test'),
  ('11111111-0000-0000-0000-00000000000b', 'owner_b@test');
insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix) values
  ('a0000000-0000-0000-0000-000000000001', 'rc-a', 'Receipt A', 6, 22, 'RA'),
  ('b0000000-0000-0000-0000-000000000001', 'rc-b', 'Receipt B', 6, 22, 'RB');
insert into venue_members (venue_id, user_id, role) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a', 'owner'),
  ('a0000000-0000-0000-0000-000000000001', '22222222-0000-0000-0000-00000000000a', 'staff'),
  ('b0000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b', 'owner');
insert into courts (id, venue_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Court 1'),
  ('b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Court 1');
insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot) values
  ('a0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 22, 300),
  ('b0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 22, 300);

-- Three held bookings (tokens captured from create_booking)
create temp table bk as
  select 'a1' as k, * from public.create_booking('rc-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 10:00+08']::timestamptz[], 'Ana', '09171000001')
  union all
  select 'a2', * from public.create_booking('rc-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 11:00+08']::timestamptz[], 'Ben', '09171000002')
  union all
  select 'a3', * from public.create_booking('rc-a', 'a1000000-0000-0000-0000-000000000001',
    array['2030-01-07 12:00+08']::timestamptz[], 'Cy', '09171000003');

-- The test switches to the visitor/owner roles below; let them read this scratch table.
grant select on bk to anon, authenticated;

-- Helper: call submit_receipt and return 'ok' or the error code
create function pg_temp.try_submit(p_key text, p_token text, p_ref text, p_path text)
returns text language plpgsql as $$
begin
  perform public.submit_receipt((select booking_id from bk where k = p_key), p_token, p_ref, p_path);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- Helper: the correct receipt path for a booking
create function pg_temp.path_for(p_key text) returns text language sql as $$
  select 'a0000000-0000-0000-0000-000000000001/' || booking_id || '/receipt.jpg' from bk where k = p_key
$$;
create function pg_temp.token(p_key text) returns text language sql as $$ select access_token from bk where k = p_key $$;

-- ---------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------
select is((select public from storage.buckets where id = 'receipts'), false, 'receipts bucket is private');
select is((select file_size_limit from storage.buckets where id = 'receipts'), 5242880::bigint, 'receipts: 5 MB per file max');
select is((select allowed_mime_types from storage.buckets where id = 'receipts'),
          array['image/jpeg', 'image/png', 'image/webp'], 'receipts: only JPG, PNG and WebP images');
select is((select public from storage.buckets where id = 'venue-assets'), true, 'venue-assets bucket (logos, QR codes) is public');

-- ---------------------------------------------------------------------
-- submit_receipt: refusals
-- ---------------------------------------------------------------------
select is(pg_temp.try_submit('a1', 'wrong-token', 'GC 1234 5678', pg_temp.path_for('a1')), 'CB006', 'wrong token: refused');
select throws_ok($$select public.submit_receipt('00000000-0000-0000-0000-000000000000', 'x', 'GC12345678', 'x/y/z.jpg')$$,
  'CB006', null, 'unknown booking: refused with the same error as a wrong token (no probing)');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'GC 1234 5678',
          'b0000000-0000-0000-0000-000000000001/' || (select booking_id from bk where k = 'a1') || '/r.jpg'),
          'CB009', 'receipt path in another venue''s folder: refused');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'GC 1234 5678', pg_temp.path_for('a2')),
          'CB009', 'receipt path in another booking''s folder: refused');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'GC 1234 5678', pg_temp.path_for('a1') || '/../../x.jpg'),
          'CB009', 'path with ".." tricks: refused');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'GC 1234 5678',
          'a0000000-0000-0000-0000-000000000001/' || (select booking_id from bk where k = 'a1') || '/'),
          'CB009', 'folder without a file name: refused');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'ab', pg_temp.path_for('a1')), 'CB010', 'reference too short: refused');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), '<script>', pg_temp.path_for('a1')), 'CB010',
          'reference with odd characters: refused');

-- ---------------------------------------------------------------------
-- submit_receipt: success, then the follow-up rules
-- ---------------------------------------------------------------------
select is((select status from public.submit_receipt((select booking_id from bk where k = 'a1'), pg_temp.token('a1'),
            '  GC 1234 5678  ', pg_temp.path_for('a1'))), 'awaiting_approval', 'valid receipt: booking moves to awaiting_approval');
select is((select reference_no || '|' || (submitted_at = now())::text from bookings where id = (select booking_id from bk where k = 'a1')),
          'GC 1234 5678|true', 'reference is saved (trimmed) and submitted_at is set');
select is(pg_temp.try_submit('a1', pg_temp.token('a1'), 'GC 9999 0000', pg_temp.path_for('a1')), 'CB007',
          'a booking can only submit one receipt');
select is(pg_temp.try_submit('a2', pg_temp.token('a2'), 'gc12345678', pg_temp.path_for('a2')), 'CB008',
          'the same reference (different spacing/case) can''t be reused at this venue');

update bookings set hold_expires_at = now() - interval '1 second' where id = (select booking_id from bk where k = 'a3');
select is(pg_temp.try_submit('a3', pg_temp.token('a3'), 'MY 5555 6666', pg_temp.path_for('a3')), 'CB007',
          'receipt after the hold expired: refused');

-- Only the Edge Function (service role) may call submit_receipt
set local role anon;
select throws_ok($$select public.submit_receipt('00000000-0000-0000-0000-000000000000', 'x', 'GC12345678', 'a/b/c.jpg')$$,
  '42501', null, 'visitors cannot call submit_receipt directly');
reset role;
set local role authenticated;
set local request.jwt.claim.sub = '11111111-0000-0000-0000-00000000000a';
select throws_ok($$select public.submit_receipt('00000000-0000-0000-0000-000000000000', 'x', 'GC12345678', 'a/b/c.jpg')$$,
  '42501', null, 'logged-in owners cannot call submit_receipt directly either');
reset role;

-- ---------------------------------------------------------------------
-- get_booking_status: what the customer's private link shows
-- ---------------------------------------------------------------------
set local role anon;
select is((select status from public.get_booking_status((select booking_id from bk where k = 'a1'), pg_temp.token('a1'))),
          'awaiting_approval', 'customer with the token sees their status');
select is((select jsonb_array_length(slots) from public.get_booking_status((select booking_id from bk where k = 'a1'), pg_temp.token('a1'))),
          1, 'status includes the booked slots');
select is((select venue_slug || '|' || court_name from public.get_booking_status((select booking_id from bk where k = 'a1'), pg_temp.token('a1'))),
          'rc-a|Court 1', 'status includes the venue and court');
select throws_ok(format($$select * from public.get_booking_status(%L, 'wrong')$$, (select booking_id from bk where k = 'a1')),
  'CB006', null, 'wrong token: no status');
reset role;
select is(
  (select array_agg(a.n order by a.o) from pg_proc p,
     unnest(p.proargnames, p.proargmodes::text[]) with ordinality as a(n, m, o)
   where p.proname = 'get_booking_status' and a.m = 't'),
  array['code','status','amount','hold_expires_at','reject_reason','cancel_reason','venue_slug','venue_name','court_name','slots'],
  'status returns no phone, name, email or token');

-- ---------------------------------------------------------------------
-- Storage policies (receipt files are uploaded by the Edge Function as service role)
-- ---------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('receipts', 'a0000000-0000-0000-0000-000000000001/booking-a/r.jpg'),
  ('receipts', 'b0000000-0000-0000-0000-000000000001/booking-b/r.jpg');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-0000-0000-0000-00000000000a';   -- owner A
select is((select count(*)::int from storage.objects where bucket_id = 'receipts'), 1, 'owner A sees only venue A''s receipt');
select is((select count(*)::int from storage.objects where name like 'b0000000%'), 0, 'owner A cannot see venue B''s receipt');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('receipts', 'a0000000-0000-0000-0000-000000000001/x/y.jpg')$$,
  '42501', null, 'owners cannot upload receipts directly (only the Edge Function can)');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('venue-assets', 'a0000000-0000-0000-0000-000000000001/qr.png')$$,
  'owner A can upload a QR code to venue A''s folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('venue-assets', 'b0000000-0000-0000-0000-000000000001/qr.png')$$,
  '42501', null, 'owner A cannot upload into venue B''s folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('venue-assets', 'not-a-uuid/qr.png')$$,
  '42501', null, 'a folder that is not a venue id is refused (no crash)');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '22222222-0000-0000-0000-00000000000a';   -- staff A
select is((select count(*)::int from storage.objects where bucket_id = 'receipts'), 1, 'staff A can see venue A''s receipt (to review it)');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('venue-assets', 'a0000000-0000-0000-0000-000000000001/logo.png')$$,
  '42501', null, 'staff cannot change venue logos/QR codes (owner-only)');
reset role;

set local role anon;
select is((select count(*)::int from storage.objects where bucket_id = 'receipts'), 0, 'visitors see no receipts');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('receipts', 'a0000000-0000-0000-0000-000000000001/x/y.jpg')$$,
  '42501', null, 'visitors cannot upload receipts directly');
reset role;

select * from finish();
rollback;
