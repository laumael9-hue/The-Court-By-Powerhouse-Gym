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
