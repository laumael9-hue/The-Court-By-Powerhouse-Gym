-- =====================================================================
-- Seed: The Court by Powerhouse Gym (this website's venue).
-- Safe to re-run: it updates the venue and replaces its price rules.
-- No personal data here (this repo is public). The alert email is set
-- directly on the live database, not in this file.
-- Other venues get their own website + seed later (same codebase,
-- different NEXT_PUBLIC_VENUE_SLUG).
-- =====================================================================

-- The venue. Rates confirmed by the owner on 2026-11-29; opening time is still a placeholder.
insert into public.venues (slug, name, timezone, open_hour, close_hour, slot_minutes, hold_minutes, booking_code_prefix)
values ('the-court', 'The Court by Powerhouse Gym', 'Asia/Manila',
        6,      -- PLACEHOLDER: 6:00 AM opening (unconfirmed)
        26,     -- confirmed: closes 2:00 AM (26 = 2 AM on the 24h+ business-day clock)
        60,     -- 1-hour slots
        30,     -- 30-minute payment hold (owner can change 15-60 in settings)
        'TC')   -- booking codes look like TC-7K2Q
on conflict (slug) do update
  set name = excluded.name, timezone = excluded.timezone, open_hour = excluded.open_hour,
      close_hour = excluded.close_hour, slot_minutes = excluded.slot_minutes,
      booking_code_prefix = excluded.booking_code_prefix;

-- One outdoor court
insert into public.courts (venue_id, name, sort_order)
select id, 'Main Court', 1 from public.venues where slug = 'the-court'
on conflict (venue_id, name) do nothing;

-- Prices (all days): day ₱300, night ₱350 until closing, gym members ₱250 any time.
delete from public.price_rules where venue_id = (select id from public.venues where slug = 'the-court');
insert into public.price_rules (venue_id, court_id, days_of_week, start_hour, end_hour, price_per_slot, member_price_per_slot)
select id, null::uuid, '{0,1,2,3,4,5,6}'::int[], 6,  18, 300, 250 from public.venues where slug = 'the-court'   -- 6 AM-6 PM (6 PM start is a PLACEHOLDER)
union all
select id, null::uuid, '{0,1,2,3,4,5,6}'::int[], 18, 26, 350, 250 from public.venues where slug = 'the-court';  -- 6 PM-2 AM
