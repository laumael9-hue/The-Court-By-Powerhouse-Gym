-- =====================================================================
-- Step 4: receipts.
--   Storage buckets:  receipts (private), venue-assets (public logos/QR codes)
--   Storage policies: who can read/write which files
--   submit_receipt()      called ONLY by the upload-receipt Edge Function
--   get_booking_status()  what the customer's private link shows
--
-- New error codes (adds to step 3's list):
--   CB006 booking not found / wrong token   CB007 not waiting for payment (paid already or expired)
--   CB008 reference number already used     CB009 receipt file path not allowed
--   CB010 reference number format invalid
-- =====================================================================

-- ---------------------------------------------------------------------
-- Buckets. Supabase Storage enforces size and file type on upload too,
-- so a direct upload can't sneak past the Edge Function's own checks.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('receipts',     'receipts',     false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),  -- 5 MB, private
  ('venue-assets', 'venue-assets', true,  2097152, array['image/jpeg', 'image/png', 'image/webp'])   -- 2 MB, public; no SVG (can carry scripts)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- Helper: turn text into a uuid, or null if it isn't one.
-- Storage paths start with the venue id; a junk folder name must be
-- refused quietly, not crash the policy check.
-- ---------------------------------------------------------------------
create or replace function private.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception when others then
  return null;                                     -- not a uuid
end;
$$;
grant execute on function private.try_uuid(text) to authenticated;

-- ---------------------------------------------------------------------
-- Storage policies (paths look like '{venue_id}/...')
-- Receipts: nobody uploads directly (no insert policy). The Edge Function
-- uses the secret key, which bypasses RLS. Members of the venue can read
-- (that's how owners/staff get signed links to view receipts).
-- ---------------------------------------------------------------------
create policy court_receipts_member_read on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts'
         and private.is_venue_member(private.try_uuid((storage.foldername(name))[1])));

-- Venue assets: public to view (public bucket); only the venue's owners can change them.
create policy court_assets_owner_read on storage.objects
  for select to authenticated
  using (bucket_id = 'venue-assets'
         and private.is_venue_owner(private.try_uuid((storage.foldername(name))[1])));

create policy court_assets_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'venue-assets'
              and private.is_venue_owner(private.try_uuid((storage.foldername(name))[1])));

create policy court_assets_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'venue-assets'
         and private.is_venue_owner(private.try_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'venue-assets'
              and private.is_venue_owner(private.try_uuid((storage.foldername(name))[1])));

create policy court_assets_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'venue-assets'
         and private.is_venue_owner(private.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------------
-- submit_receipt(): attach the payment reference + uploaded receipt to a
-- held booking and move it to awaiting_approval.
-- Only the upload-receipt Edge Function calls this (granted to service_role only).
-- ---------------------------------------------------------------------
create or replace function public.submit_receipt(
  p_booking_id   uuid,
  p_access_token text,
  p_reference_no text,
  p_receipt_path text
)
returns table (status text, submitted_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  b        public.bookings%rowtype;
  v_ref    text := trim(coalesce(p_reference_no, ''));    -- what the customer typed, trimmed
  v_prefix text;                                          -- '{venue_id}/{booking_id}/'
  v_file   text;                                          -- the file name after the prefix
begin
  -- 1. Find the booking and check the token. Lock the row so two submits can't race.
  --    Unknown booking and wrong token give the SAME error, so nobody can probe ids.
  select * into b from public.bookings where id = p_booking_id for update;
  if not found
     or b.access_token_hash <> encode(sha256(convert_to(coalesce(p_access_token, ''), 'UTF8')), 'hex') then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;

  -- 2. Must still be waiting for payment, and the hold must not have run out.
  if b.status <> 'held' or b.hold_expires_at <= now() then
    raise exception 'This booking is no longer waiting for payment' using errcode = 'CB007';
  end if;

  -- 3. Reference number: 4-50 letters, numbers, spaces or dashes, starting with a letter/number.
  if v_ref !~ '^[A-Za-z0-9][A-Za-z0-9 -]{3,49}$' then
    raise exception 'Please enter the reference number exactly as shown on your receipt' using errcode = 'CB010';
  end if;

  -- 4. The file must sit directly in this booking's own folder: {venue_id}/{booking_id}/{file}
  v_prefix := b.venue_id::text || '/' || b.id::text || '/';
  v_file   := substr(coalesce(p_receipt_path, ''), length(v_prefix) + 1);
  if left(coalesce(p_receipt_path, ''), length(v_prefix)) <> v_prefix
     or v_file !~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$'  -- one plain file name, no slashes
     or position('..' in v_file) > 0 then
    raise exception 'Receipt file is not in this booking''s folder' using errcode = 'CB009';
  end if;

  -- 5. Save it. The unique index from step 1 refuses a reference already used at this venue.
  begin
    update public.bookings
       set status       = 'awaiting_approval',
           reference_no = v_ref,
           receipt_path = p_receipt_path,
           submitted_at = now()
     where id = b.id;
  exception when unique_violation then
    raise exception 'This reference number was already used for another booking' using errcode = 'CB008';
  end;

  return query select 'awaiting_approval'::text, now();
end;
$$;
revoke execute on function public.submit_receipt(uuid, text, text, text) from public, anon, authenticated;
grant  execute on function public.submit_receipt(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- get_booking_status(): the customer's private status page.
-- Needs the booking id AND the token. Returns no phone, name, email or token.
-- A hold that ran out shows as 'expired' even before the cron job marks it.
-- ---------------------------------------------------------------------
create or replace function public.get_booking_status(p_booking_id uuid, p_access_token text)
returns table (code text, status text, amount numeric, hold_expires_at timestamptz, reject_reason text,
               venue_slug text, venue_name text, court_name text, slots jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select b.code,
         case when b.status = 'held' and b.hold_expires_at <= now() then 'expired' else b.status end,
         b.amount,
         b.hold_expires_at,
         b.reject_reason,
         v.slug,
         v.name,
         c.name,
         coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                     from public.booking_slots s where s.booking_id = b.id), '[]'::jsonb)
    from public.bookings b
    join public.venues v on v.id = b.venue_id
    join public.courts c on c.id = b.court_id
   where b.id = p_booking_id
     and b.access_token_hash = encode(sha256(convert_to(coalesce(p_access_token, ''), 'UTF8')), 'hex');
  if not found then
    raise exception 'Booking not found' using errcode = 'CB006';
  end if;
end;
$$;
revoke execute on function public.get_booking_status(uuid, text) from public;
grant  execute on function public.get_booking_status(uuid, text) to anon, authenticated, service_role;
