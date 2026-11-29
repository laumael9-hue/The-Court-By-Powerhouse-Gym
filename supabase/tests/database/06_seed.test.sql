-- =====================================================================
-- Step 7 tests: The Court's seed data produces the owner's real prices.
-- Loads supabase/seed.sql inside this transaction (rolled back after).
-- =====================================================================
begin;
\ir ../../seed.sql
\ir ../../seed.sql
select plan(9);

select is((select count(*)::int from venues where slug = 'the-court'), 1, 'running the seed twice still gives one venue');
select is((select count(*)::int from price_rules pr join venues v on v.id = pr.venue_id where v.slug = 'the-court'), 2,
  'and exactly two price rules (no duplicates)');
select is((select hold_minutes from venues where slug = 'the-court'), 30, 'payment hold is 30 minutes');

create function pg_temp.price(p_start timestamptz, p_member boolean default false) returns numeric language sql as $$
  select amount from public.create_booking('the-court',
    (select c.id from courts c join venues v on v.id = c.venue_id where v.slug = 'the-court' and c.name = 'Main Court'),
    array[p_start], 'Seed Test', '0917' || lpad((floor(random() * 9999999))::int::text, 7, '0'), null, p_member,
    case when p_member then 'PH-1' end)
$$;

select is(pg_temp.price('2030-01-07 08:00+08'), 300.00, '8 AM costs ₱300 (day)');
select is(pg_temp.price('2030-01-07 17:00+08'), 300.00, '5 PM still costs ₱300');
select is(pg_temp.price('2030-01-07 18:00+08'), 350.00, '6 PM costs ₱350 (night)');
select is(pg_temp.price('2030-01-08 01:00+08'), 350.00, '1 AM (Monday night) costs ₱350');
select is(pg_temp.price('2030-01-07 09:00+08', true), 250.00, 'gym member pays ₱250 in the day');
select is(pg_temp.price('2030-01-07 21:00+08', true), 250.00, 'gym member pays ₱250 at night too');

select * from finish();
rollback;
