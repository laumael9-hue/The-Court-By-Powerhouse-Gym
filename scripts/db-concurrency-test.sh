#!/usr/bin/env bash
# Required test #1: two (here: 10) customers book the same court and hour at
# the same moment. Each call runs in its own database connection, in parallel.
# Exactly one may succeed; every other must get "slot taken" (CB001).
# Usage (called by db-test.sh): db-concurrency-test.sh <socket dir> <port> <db>
set -euo pipefail
SOCK="$1"; PORT="$2"; DB="$3"
PSQL="psql -X -q -t -A -h $SOCK -p $PORT -U postgres -d $DB -v ON_ERROR_STOP=1 -v VERBOSITY=verbose"  # verbose: errors include their code (CB001)
RACERS=10
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

# Committed fixture (the pgTAP files roll back, so they leave nothing behind).
$PSQL > /dev/null <<'SQL'
insert into venues (id, slug, name, open_hour, close_hour, booking_code_prefix)
  values ('e0000000-0000-0000-0000-000000000001', 'race-venue', 'Race Venue', 6, 22, 'RV');
insert into courts (id, venue_id, name)
  values ('e1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Court 1');
insert into price_rules (venue_id, days_of_week, start_hour, end_hour, price_per_slot)
  values ('e0000000-0000-0000-0000-000000000001', '{0,1,2,3,4,5,6}', 6, 22, 300);
SQL

# Fire all racers at once, as the server role the create-booking Edge Function uses, each with a different phone.
for i in $(seq 1 $RACERS); do
  phone=$(printf '0917%07d' "$i")
  ( $PSQL -c "set role service_role; select code from public.create_booking(
        'race-venue', 'e1000000-0000-0000-0000-000000000001',
        array['2030-01-07 10:00+08']::timestamptz[], 'Racer $i', '$phone')" \
      > "$OUT/$i.out" 2> "$OUT/$i.err" && echo ok > "$OUT/$i.status" || echo fail > "$OUT/$i.status" ) &
done
wait

# "|| true": grep exits 1 when nothing matches, which must not abort the script before we report
wins=$( (grep -l '^ok$' "$OUT"/*.status || true) | wc -l)
taken=$( (grep -l 'CB001' "$OUT"/*.err || true) | wc -l)
rows=$($PSQL -c "select count(*) from booking_slots where court_id = 'e1000000-0000-0000-0000-000000000001' and is_active")

echo "concurrency: $RACERS racers -> $wins succeeded, $taken got 'slot taken', $rows active slot row(s)"
if [ "$wins" -eq 1 ] && [ "$taken" -eq $((RACERS - 1)) ] && [ "$rows" -eq 1 ]; then
  echo "concurrency: PASS"
else
  echo "concurrency: FAIL"; cat "$OUT"/*.err | sort | uniq -c | head; exit 1
fi
