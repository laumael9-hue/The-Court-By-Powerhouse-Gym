-- =====================================================================
-- Step 1: schema, indexes and constraints for the multi-tenant court
-- booking system. Every tenant-owned table carries venue_id.
-- Rules that must never break (double booking, tenant separation, status
-- moves) are enforced here in the database, not in the app.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------
-- btree_gist lets one GiST index compare plain values (court_id with =)
-- AND time ranges (with &&). The double-booking rule needs both at once.
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- Helper: normalize a Philippine mobile number to +639XXXXXXXXX.
-- Accepts 09XXXXXXXXX, 639XXXXXXXXX or +639XXXXXXXXX, with spaces/dashes.
-- Raises an error (code 22023 = invalid parameter) for anything else.
-- ---------------------------------------------------------------------
create or replace function public.normalize_ph_mobile(raw text)
returns text
language plpgsql
immutable                                  -- same input always gives same output
set search_path = ''                       -- no search_path tricks: everything is schema-qualified
as $$
declare
  digits text := regexp_replace(coalesce(raw, ''), '[\s\-()]', '', 'g');  -- drop spaces, dashes, brackets
begin
  if digits ~ '^09\d{9}$' then             -- local format: 09171234567
    return '+63' || substr(digits, 2);     -- keep the 9 onwards, add country code
  elsif digits ~ '^639\d{9}$' then         -- country code without the plus
    return '+' || digits;
  elsif digits ~ '^\+639\d{9}$' then       -- already normalized
    return digits;
  end if;
  raise exception 'Invalid PH mobile number: %', raw
    using errcode = '22023',               -- invalid_parameter_value
          hint = 'Use 09XXXXXXXXX or +639XXXXXXXXX';
end;
$$;

-- ---------------------------------------------------------------------
-- venues: one row per venue (tenant)
-- ---------------------------------------------------------------------
create table public.venues (
  id                  uuid primary key default gen_random_uuid(),     -- venue id
  slug                text not null unique                            -- used in URLs: /v/{slug}
                      check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),      -- lowercase words joined by dashes
  name                text not null check (length(trim(name)) > 0),   -- display name
  timezone            text not null default 'Asia/Manila',            -- all venues are in PH for now
  open_hour           int  not null check (open_hour between 0 and 23),  -- first bookable hour (0-23)
  close_hour          int  not null,                                  -- closing hour; may pass midnight (26 = 2 AM)
  slot_minutes        int  not null default 60
                      check (slot_minutes between 15 and 240),        -- length of one bookable slot
  hold_minutes        int  not null default 30
                      check (hold_minutes between 15 and 60),         -- how long a held slot waits for payment
  payment_qr_path     text,                                           -- QR image in the venue-assets bucket
  logo_path           text,                                           -- logo in the venue-assets bucket
  alert_email         text,                                           -- where new-receipt alerts go
  booking_code_prefix text not null
                      check (booking_code_prefix ~ '^[A-Z]{2,4}$'),   -- e.g. 'DC' in booking code DC-7K2Q
  is_active           boolean not null default true,                  -- inactive venues can't take bookings
  created_at          timestamptz not null default now(),
  -- Closing must be after opening, and at most 24 hours after it.
  constraint venues_hours_valid check (close_hour > open_hour and close_hour <= open_hour + 24)
);

-- ---------------------------------------------------------------------
-- venue_members: which logged-in users run which venue
-- ---------------------------------------------------------------------
create table public.venue_members (
  venue_id   uuid not null references public.venues(id) on delete cascade,  -- the venue
  user_id    uuid not null references auth.users(id) on delete cascade,     -- the Supabase Auth user
  role       text not null check (role in ('owner', 'staff')),             -- owner or staff
  created_at timestamptz not null default now(),
  primary key (venue_id, user_id)                                          -- one membership per user per venue
);

-- ---------------------------------------------------------------------
-- courts: the bookable courts of each venue
-- ---------------------------------------------------------------------
create table public.courts (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references public.venues(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  is_active  boolean not null default true,     -- hide a court without deleting history
  sort_order int not null default 0,            -- display order on the venue page
  created_at timestamptz not null default now(),
  unique (venue_id, name),                      -- no two courts with the same name at one venue
  unique (id, venue_id)                         -- lets other tables prove "this court belongs to this venue"
);

-- ---------------------------------------------------------------------
-- price_rules: price per slot by day of week and hour range
-- Hours use the venue's "business day" clock, so 24-26 means 12 AM-2 AM
-- after that day. days_of_week: 0 = Sunday ... 6 = Saturday.
-- ---------------------------------------------------------------------
create table public.price_rules (
  id                    uuid primary key default gen_random_uuid(),
  venue_id              uuid not null references public.venues(id) on delete cascade,
  court_id              uuid,                                   -- null = applies to all courts
  days_of_week          int[] not null
                        check (cardinality(days_of_week) > 0
                               and days_of_week <@ array[0,1,2,3,4,5,6]),  -- only valid weekdays
  start_hour            int not null check (start_hour between 0 and 47),
  end_hour              int not null,
  price_per_slot        numeric(10,2) not null check (price_per_slot > 0),          -- never ₱0
  member_price_per_slot numeric(10,2) check (member_price_per_slot > 0),            -- null = no member price
  created_at            timestamptz not null default now(),
  constraint price_rules_hours_valid check (end_hour > start_hour and end_hour <= 48),
  -- A court-specific rule must use a court from the same venue.
  -- (MATCH SIMPLE: skipped when court_id is null, i.e. all-courts rules.)
  foreign key (court_id, venue_id) references public.courts(id, venue_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- bookings: one customer booking (one or more consecutive slots)
-- ---------------------------------------------------------------------
create table public.bookings (
  id                uuid primary key default gen_random_uuid(),
  venue_id          uuid not null references public.venues(id),
  court_id          uuid not null,
  code              text not null unique,                       -- short code shown to the customer
  customer_name     text not null check (length(trim(customer_name)) between 1 and 100),
  customer_phone    text not null check (customer_phone ~ '^\+639\d{9}$'),  -- normalized by trigger below
  customer_email    text check (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  is_member         boolean not null default false,             -- customer claims the member rate
  member_id         text,                                       -- membership ID staff will check
  amount            numeric(10,2) not null check (amount > 0),  -- price snapshot, set by create_booking
  status            text not null default 'held'
                    check (status in ('held','awaiting_approval','approved','rejected','expired','cancelled')),
  hold_expires_at   timestamptz,                                -- when an unpaid hold lapses
  reference_no      text,                                       -- payment reference typed by the customer
  receipt_path      text,                                       -- receipt image in the receipts bucket
  access_token_hash text not null,                              -- hash of the customer's private token
  submitted_at      timestamptz,                                -- when the receipt came in
  decided_at        timestamptz,                                -- when staff approved/rejected
  decided_by        uuid references auth.users(id) on delete set null,
  reject_reason     text,                                       -- shown to the customer on rejection
  created_at        timestamptz not null default now(),

  -- The court must belong to the same venue (tenant separation).
  foreign key (court_id, venue_id) references public.courts(id, venue_id),
  -- Lets booking_slots prove they copy the booking's venue and court.
  unique (id, venue_id, court_id),
  -- Members must give an ID the owner can check.
  constraint bookings_member_needs_id check (not is_member or length(trim(coalesce(member_id, ''))) > 0),
  -- A hold always has an expiry.
  constraint bookings_held_needs_expiry check (status <> 'held' or hold_expires_at is not null),
  -- Past the payment step there must be a reference number and a receipt.
  constraint bookings_submitted_needs_receipt check (
    status not in ('awaiting_approval', 'approved')
    or (length(trim(coalesce(reference_no, ''))) > 0 and receipt_path is not null)),
  -- A rejection must say why.
  constraint bookings_reject_needs_reason check (
    status <> 'rejected' or length(trim(coalesce(reject_reason, ''))) > 0)
);

-- ---------------------------------------------------------------------
-- booking_slots: the individual time slots a booking occupies
-- ---------------------------------------------------------------------
create table public.booking_slots (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null,
  venue_id   uuid not null,
  court_id   uuid not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  is_active  boolean not null default true,     -- false once the booking is rejected/expired/cancelled
  constraint booking_slots_time_valid check (ends_at > starts_at),
  -- Slot must copy its booking's venue and court exactly.
  foreign key (booking_id, venue_id, court_id)
    references public.bookings(id, venue_id, court_id) on delete cascade,
  -- THE double-booking rule: on one court, no two active slots may overlap in time.
  -- '[)' = start included, end excluded, so 18:00-19:00 and 19:00-20:00 don't clash.
  constraint booking_slots_no_overlap exclude using gist (
    court_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (is_active)
);

-- ---------------------------------------------------------------------
-- Indexes for the common lookups
-- ---------------------------------------------------------------------
create index bookings_venue_status_idx   on public.bookings (venue_id, status);        -- owner's review queue
create index bookings_hold_expiry_idx    on public.bookings (hold_expires_at) where status = 'held';  -- expire_holds()
create index bookings_phone_idx          on public.bookings (venue_id, customer_phone) where status = 'held';  -- 2-holds-per-phone rule
create index booking_slots_court_idx     on public.booking_slots (court_id, starts_at); -- availability
create index booking_slots_booking_idx   on public.booking_slots (booking_id);         -- slots of one booking
create index courts_venue_idx            on public.courts (venue_id);
create index price_rules_venue_idx       on public.price_rules (venue_id);
create index venue_members_user_idx      on public.venue_members (user_id);            -- "which venues am I in?"

-- The same payment reference can't be used twice at one venue while a booking
-- with it is still live. Spaces and letter case are ignored, so "GC 1234" = "gc1234".
create unique index bookings_reference_unique_idx
  on public.bookings (venue_id, upper(regexp_replace(reference_no, '\s', '', 'g')))
  where reference_no is not null and status in ('held', 'awaiting_approval', 'approved');

-- ---------------------------------------------------------------------
-- Trigger: normalize phone numbers on every insert/update
-- ---------------------------------------------------------------------
create or replace function public.bookings_normalize_phone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.customer_phone := public.normalize_ph_mobile(new.customer_phone);  -- raises if not a PH mobile
  return new;
end;
$$;

create trigger bookings_normalize_phone
  before insert or update of customer_phone on public.bookings
  for each row execute function public.bookings_normalize_phone();

-- ---------------------------------------------------------------------
-- Trigger: only allowed status moves (section 4 of CLAUDE.md)
--   new booking            -> held
--   held                   -> awaiting_approval | expired
--   awaiting_approval      -> approved | rejected
--   approved               -> cancelled
-- Anything else raises an error (P0001).
-- ---------------------------------------------------------------------
create or replace function public.bookings_guard_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'held' then
      raise exception 'New bookings must start as held, not %', new.status;
    end if;
    return new;
  end if;

  if new.status = old.status then
    return new;                                    -- not a status change
  end if;

  if (old.status, new.status) not in (
       ('held', 'awaiting_approval'), ('held', 'expired'),
       ('awaiting_approval', 'approved'), ('awaiting_approval', 'rejected'),
       ('approved', 'cancelled')) then
    raise exception 'Booking % cannot move from % to %', old.code, old.status, new.status;
  end if;
  return new;
end;
$$;

create trigger bookings_guard_status
  before insert or update of status on public.bookings
  for each row execute function public.bookings_guard_status();

-- ---------------------------------------------------------------------
-- Trigger: when a booking ends (rejected/expired/cancelled), free its
-- slots in the same transaction so the time becomes bookable again.
-- ---------------------------------------------------------------------
create or replace function public.bookings_free_slots()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('rejected', 'expired', 'cancelled') and old.status is distinct from new.status then
    update public.booking_slots set is_active = false
    where booking_id = new.id and is_active;
  end if;
  return null;                                     -- AFTER trigger: return value ignored
end;
$$;

create trigger bookings_free_slots
  after update of status on public.bookings
  for each row execute function public.bookings_free_slots();

-- ---------------------------------------------------------------------
-- Trigger: a freed slot stays freed. Switching it back on could
-- silently resurrect a dead booking's claim on the court.
-- ---------------------------------------------------------------------
create or replace function public.booking_slots_no_reactivate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_active = false and new.is_active = true then
    raise exception 'A freed slot cannot be reactivated; create a new booking instead';
  end if;
  return new;
end;
$$;

create trigger booking_slots_no_reactivate
  before update of is_active on public.booking_slots
  for each row execute function public.booking_slots_no_reactivate();

-- ---------------------------------------------------------------------
-- Row Level Security: ON for every table, with no policies yet.
-- That means "deny all" for anon/authenticated until step 2 adds policies.
-- ---------------------------------------------------------------------
alter table public.venues        enable row level security;
alter table public.venue_members enable row level security;
alter table public.courts        enable row level security;
alter table public.price_rules   enable row level security;
alter table public.bookings      enable row level security;
alter table public.booking_slots enable row level security;
