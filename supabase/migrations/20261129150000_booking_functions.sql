-- =====================================================================
-- Step 3: the booking engine.
--   create_booking()   customers hold slots; price is computed here, never sent by the client
--   get_availability() which slots are taken (no customer data)
--   expire_holds()     frees unpaid holds; pg_cron runs it every minute
--
-- Error codes the website can show friendly messages for:
--   CB001 slot taken        CB002 invalid slots      CB003 venue/court not found
--   CB004 too many holds    CB005 no price rule      22023 invalid phone number
-- =====================================================================

-- ---------------------------------------------------------------------
-- Booking code: prefix + 4 characters, e.g. TC-7K2Q.
-- The alphabet skips look-alikes (0/O, 1/I/L) so codes are easy to read out.
-- Randomness comes from gen_random_uuid(), which uses a secure generator.
-- ---------------------------------------------------------------------
create or replace function private.new_booking_code(p_prefix text)
returns text
language plpgsql
volatile                                                   -- different result every call
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; -- 31 easy-to-read characters
  bytes    bytea := uuid_send(gen_random_uuid());              -- 16 random bytes
  result   text  := '';
begin
  for i in 0..3 loop                                           -- bytes 0-3 are fully random in a v4 UUID
    result := result || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
  end loop;
  return p_prefix || '-' || result;
end;
$$;
revoke execute on function private.new_booking_code(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- expire_holds(): mark overdue holds as expired. The status trigger from
-- step 1 frees their slots in the same transaction. Returns how many.
-- ---------------------------------------------------------------------
create or replace function public.expire_holds()
returns int
language plpgsql
security definer                                           -- runs as owner: bypasses RLS on purpose
set search_path = ''
as $$
declare
  expired_count int;
begin
  update public.bookings
     set status = 'expired'
   where status = 'held'
     and hold_expires_at <= now();
  get diagnostics expired_count = row_count;               -- number of rows just updated
  return expired_count;
end;
$$;
-- Only the scheduler (and server-side code) may run it.
revoke execute on function public.expire_holds() from public, anon, authenticated;
grant  execute on function public.expire_holds() to service_role;

-- ---------------------------------------------------------------------
-- create_booking(): hold 1-4 back-to-back slots on one court.
-- All checks and the price happen here, inside one transaction.
-- Returns the private access token ONCE; only its SHA-256 hash is stored.
-- ---------------------------------------------------------------------
create or replace function public.create_booking(
  p_venue_slug     text,
  p_court_id       uuid,
  p_slot_starts    timestamptz[],
  p_customer_name  text,
  p_customer_phone text,
  p_customer_email text    default null,
  p_is_member      boolean default false,
  p_member_id      text    default null
)
returns table (booking_id uuid, code text, amount numeric, hold_expires_at timestamptz, access_token text)
language plpgsql
volatile
security definer                                           -- customers have no direct table access (RLS)
set search_path = ''
as $$
#variable_conflict use_column
declare
  v           public.venues%rowtype;                        -- the venue being booked
  v_phone     text;                                         -- normalized +639XXXXXXXXX
  v_starts    timestamptz[];                                -- slot starts, sorted
  v_count     int;                                          -- how many slots
  v_start     timestamptz;
  v_local     timestamp;                                    -- slot start on the venue's wall clock
  v_minute    int;                                          -- minutes since midnight of the business day
  v_dow       int;                                          -- business day of week (0 = Sunday)
  v_rule      record;                                       -- matching price rule
  v_total     numeric(10,2) := 0;                           -- running price
  v_holds     int;                                          -- active holds for this phone
  v_token     text;                                         -- private token for the customer
  v_code      text;
  v_id        uuid;
  v_expires   timestamptz;
begin
  -- 1. Venue and court must exist, be active, and belong together.
  select * into v from public.venues where slug = p_venue_slug and is_active;
  if not found then
    raise exception 'Venue not found' using errcode = 'CB003';
  end if;
  perform 1 from public.courts c where c.id = p_court_id and c.venue_id = v.id and c.is_active;
  if not found then
    raise exception 'Court not found at this venue' using errcode = 'CB003';
  end if;

  -- 2. Phone must be a PH mobile (raises 22023 otherwise).
  v_phone := public.normalize_ph_mobile(p_customer_phone);

  -- 3. Free any overdue holds at this venue first, so a lapsed hold never blocks a new customer.
  update public.bookings b
     set status = 'expired'
   where b.venue_id = v.id and b.status = 'held' and b.hold_expires_at <= now();

  -- 4. Slot list: 1 to 4 slots, no duplicates, sorted.
  v_count := coalesce(cardinality(p_slot_starts), 0);
  if v_count = 0 or v_count > 4 then
    raise exception 'Pick between 1 and 4 slots' using errcode = 'CB002';
  end if;
  select array_agg(s order by s) into v_starts from unnest(p_slot_starts) as s;
  if (select count(distinct s) from unnest(v_starts) as s) <> v_count or array_position(v_starts, null) is not null then
    raise exception 'Each slot can only be picked once' using errcode = 'CB002';
  end if;

  -- 5. Check every slot and add up its price.
  for i in 1 .. v_count loop
    v_start := v_starts[i];

    -- back-to-back: each slot starts exactly when the previous one ends
    if i > 1 and v_start <> v_starts[i - 1] + make_interval(mins => v.slot_minutes) then
      raise exception 'Slots must be back-to-back' using errcode = 'CB002';
    end if;
    -- not in the past
    if v_start <= now() then
      raise exception 'That time has already passed' using errcode = 'CB002';
    end if;

    -- Where does this slot sit on the venue's business day?
    -- A 1 AM slot at a venue open until 2 AM belongs to the PREVIOUS day (minute 1500).
    v_local  := v_start at time zone v.timezone;
    v_minute := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;
    v_dow    := extract(dow from v_local)::int;
    if v_minute < v.open_hour * 60 then
      v_minute := v_minute + 1440;                          -- after midnight: continue yesterday's clock
      v_dow    := (v_dow + 6) % 7;                          -- and yesterday's weekday
    end if;

    -- inside opening hours, and on the slot grid (e.g. on the hour for 60-minute slots)
    if extract(second from v_local) <> 0
       or v_minute < v.open_hour * 60
       or v_minute + v.slot_minutes > v.close_hour * 60
       or (v_minute - v.open_hour * 60) % v.slot_minutes <> 0 then
      raise exception 'That time is outside opening hours or not a valid slot' using errcode = 'CB002';
    end if;

    -- Price: a court-specific rule beats an all-courts rule; newest rule wins a tie.
    select pr.price_per_slot, pr.member_price_per_slot into v_rule
      from public.price_rules pr
     where pr.venue_id = v.id
       and (pr.court_id = p_court_id or pr.court_id is null)
       and v_dow = any (pr.days_of_week)
       and pr.start_hour * 60 <= v_minute
       and v_minute + v.slot_minutes <= pr.end_hour * 60
     order by (pr.court_id is null), pr.created_at desc
     limit 1;
    if not found then
      raise exception 'No price is set for that time. Please contact the venue.' using errcode = 'CB005';
    end if;

    -- Members pay the member price when the rule has one, otherwise the regular price.
    v_total := v_total + case
      when coalesce(p_is_member, false) and v_rule.member_price_per_slot is not null
        then v_rule.member_price_per_slot
      else v_rule.price_per_slot
    end;
  end loop;

  -- 6. At most 2 active holds per phone per venue (stops one person holding every slot).
  -- The lock makes two simultaneous requests from the same phone wait for each other.
  perform pg_advisory_xact_lock(hashtext(v.id::text || v_phone));
  select count(*) into v_holds
    from public.bookings b
   where b.venue_id = v.id and b.customer_phone = v_phone and b.status = 'held';
  if v_holds >= 2 then
    raise exception 'This number already has 2 bookings waiting for payment' using errcode = 'CB004';
  end if;

  -- 7. Private token: 64 hex characters (two random UUIDs). We keep only its hash.
  v_token   := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(mins => v.hold_minutes);

  -- 8. Insert the booking. Retry on the rare chance a booking code is already used.
  for attempt in 1 .. 5 loop
    v_code := private.new_booking_code(v.booking_code_prefix);
    begin
      insert into public.bookings (venue_id, court_id, code, customer_name, customer_phone, customer_email,
                                   is_member, member_id, amount, hold_expires_at, access_token_hash)
      values (v.id, p_court_id, v_code, trim(p_customer_name), v_phone, nullif(trim(p_customer_email), ''),
              coalesce(p_is_member, false), nullif(trim(p_member_id), ''), v_total, v_expires,
              encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
      returning id into v_id;
      exit;                                                 -- inserted: leave the retry loop
    exception when unique_violation then
      if attempt = 5 then raise; end if;                    -- give up after 5 code collisions
    end;
  end loop;

  -- 9. Insert the slots. The exclusion constraint is the final judge:
  -- if another customer got there first (even a millisecond earlier), this fails
  -- and the whole booking is undone.
  begin
    insert into public.booking_slots (booking_id, venue_id, court_id, starts_at, ends_at)
    select v_id, v.id, p_court_id, s, s + make_interval(mins => v.slot_minutes)
      from unnest(v_starts) as s;
  exception when exclusion_violation then
    raise exception 'Sorry, that time was just taken. Please pick another slot.' using errcode = 'CB001';
  end;

  return query select v_id, v_code, v_total, v_expires, v_token;
end;
$$;
revoke execute on function public.create_booking(text, uuid, timestamptz[], text, text, text, boolean, text) from public;
grant  execute on function public.create_booking(text, uuid, timestamptz[], text, text, text, boolean, text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- get_availability(): taken slots on one business day of a venue.
-- Returns court + times only. No names, phones, codes or statuses.
-- "Business day" runs from open_hour to close_hour, so a 2 AM close
-- includes the early hours of the next calendar day.
-- ---------------------------------------------------------------------
create or replace function public.get_availability(p_venue_slug text, p_date date)
returns table (court_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.court_id, s.starts_at, s.ends_at
    from public.venues v
    join public.booking_slots s on s.venue_id = v.id and s.is_active
    join public.bookings b      on b.id = s.booking_id
   where v.slug = p_venue_slug
     and v.is_active
     and not (b.status = 'held' and b.hold_expires_at <= now())  -- lapsed holds count as free
     and s.starts_at < (p_date + make_interval(hours => v.close_hour)) at time zone v.timezone
     and s.ends_at   > (p_date + make_interval(hours => v.open_hour))  at time zone v.timezone
   order by s.court_id, s.starts_at;
$$;
revoke execute on function public.get_availability(text, date) from public;
grant  execute on function public.get_availability(text, date) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- pg_cron: run expire_holds() every minute (Supabase's documented setup).
-- cron.schedule with an existing job name updates that job, so this is safe to re-run.
-- ---------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule('expire-holds', '* * * * *', $$select public.expire_holds()$$);
