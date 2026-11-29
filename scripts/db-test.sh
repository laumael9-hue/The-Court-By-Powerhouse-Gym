#!/usr/bin/env bash
# Runs the database tests on a throwaway local Postgres 16 database.
#   1. starts a local Postgres cluster in .pgdata/ (created on first run)
#   2. recreates the "court_test" database from scratch
#   3. applies the Supabase stand-in, then every migration in order
#   4. runs the pgTAP tests in supabase/tests/database with pg_prove
# Usage: npm run test:db
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$ROOT/.pgdata"
PORT=54329
DB=court_test

# Postgres refuses to run as root, so in the root-only dev container we act as the "postgres" user.
as_pg() { if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }

if [ ! -f "$DATA/PG_VERSION" ]; then
  mkdir -p "$DATA"
  [ "$(id -u)" = "0" ] && chown postgres "$DATA"
  as_pg "$PGBIN/initdb -D '$DATA' -A trust -U postgres" > /dev/null
fi

# pg_cron must be preloaded and pointed at the test database (Supabase does this for us).
CONF="$DATA/postgresql.conf"
if ! grep -q "^shared_preload_libraries = 'pg_cron'" "$CONF"; then
  as_pg "printf \"\nshared_preload_libraries = 'pg_cron'\ncron.database_name = '$DB'\ncron.timezone = 'UTC'\n\" >> '$CONF'"
  as_pg "$PGBIN/pg_ctl -D '$DATA' status" > /dev/null 2>&1 && as_pg "$PGBIN/pg_ctl -D '$DATA' -m fast -w stop" > /dev/null
fi

# Start the server if it isn't running (socket lives inside .pgdata, not /tmp).
if ! as_pg "$PGBIN/pg_ctl -D '$DATA' status" > /dev/null 2>&1; then
  as_pg "$PGBIN/pg_ctl -D '$DATA' -o \"-p $PORT -k '$DATA'\" -l '$DATA/server.log' -w start" > /dev/null
fi

PSQL="psql -X -q -h $DATA -p $PORT -U postgres -v ON_ERROR_STOP=1"

# Fresh database every run so tests never depend on leftovers.
$PSQL -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" > /dev/null
$PSQL -d $DB -c "create extension if not exists pgtap" > /dev/null
$PSQL -d $DB -f "$ROOT/supabase/tests/support/supabase_shim.sql" > /dev/null

for f in "$ROOT"/supabase/migrations/*.sql; do
  [ -e "$f" ] || continue
  echo "applying $(basename "$f")"
  $PSQL -d $DB -f "$f" > /dev/null
done

pg_prove -h "$DATA" -p $PORT -U postgres -d $DB "$ROOT"/supabase/tests/database/*.test.sql

# Real concurrency: separate connections racing for the same slot (pgTAP runs in one connection).
bash "$ROOT/scripts/db-concurrency-test.sh" "$DATA" "$PORT" "$DB"
