-- =====================================================================
-- Local stand-in for the parts of Supabase our migrations depend on.
-- Used ONLY by scripts/db-test.sh on plain Postgres (no Docker here).
-- Never applied to the real Supabase project, which already has these.
-- =====================================================================

-- Supabase's API roles. Created once per cluster (roles are cluster-wide).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;                      -- visitors who are not logged in
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;             -- logged-in owners/staff
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;    -- server-only key used by Edge Functions
  end if;
end $$;

-- Supabase installs extensions into a schema called "extensions".
create schema if not exists extensions;

-- Minimal copy of Supabase Auth: a users table and auth.uid().
create schema if not exists auth;
create table if not exists auth.users (
  id    uuid primary key default gen_random_uuid(), -- same type Supabase uses for user ids
  email text                                        -- enough for tests
);

-- In Supabase, auth.uid() reads the logged-in user's id from the request's JWT.
-- Here tests set it with: set local request.jwt.claim.sub = '<uuid>';
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- Supabase lets the API roles use the public schema and, by default, every table in it.
-- Row Level Security is what actually restricts them, so we mirror that setup.
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Minimal copy of Supabase Storage: buckets, objects and foldername().
-- Enough to test our bucket settings and storage.objects RLS policies.
-- ---------------------------------------------------------------------
create schema if not exists storage;
create table if not exists storage.buckets (
  id                 text primary key,              -- bucket name, e.g. 'receipts'
  name               text not null,
  public             boolean default false,         -- public = files readable by URL without a key
  file_size_limit    bigint,                        -- max bytes per file
  allowed_mime_types text[],                        -- e.g. {image/jpeg,image/png}
  created_at         timestamptz default now()
);
create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets(id),
  name       text,                                  -- full path inside the bucket, e.g. 'venue/booking/file.jpg'
  owner      uuid,
  metadata   jsonb,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;
-- Supabase's helper: the folder parts of a path ('a/b/c.jpg' -> {a,b})
create or replace function storage.foldername(name text) returns text[]
language plpgsql immutable as $$
declare parts text[];
begin
  select string_to_array(name, '/') into parts;
  return parts[1:array_length(parts, 1) - 1];
end $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
