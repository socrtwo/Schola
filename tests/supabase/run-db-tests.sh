#!/usr/bin/env bash
# Runs Schola's Supabase SQL against a real PostgreSQL database.
#
#   tests/supabase/run-db-tests.sh            start a throw-away PostgreSQL, test, stop it
#   tests/supabase/run-db-tests.sh --keep     leave it running (prints its address)
#
# What it does:
#   1. starts a temporary PostgreSQL cluster (or uses SCHOLA_TEST_DATABASE_URL,
#      which must name an EMPTY database you can drop objects in, as a superuser);
#   2. applies tests/supabase/db/supabase-stub.sql (a minimal stand-in for
#      Supabase's auth and storage schemas and roles), then every file in
#      supabase/migrations in order, then the test helpers;
#      A second database takes the older migrations and then the update script in
#      supabase/updates, keeps its records, and must end up like the first;
#   3. runs every tests/supabase/db/*.test.sql file (each in a transaction
#      that is rolled back) and the concurrency test (parallel connections);
#   4. if a PostgREST binary is available (POSTGREST_BIN, or "postgrest" on
#      PATH), starts it and runs the vitest suites that need a database:
#      the JavaScript-vs-SQL cross-checks, the DataStore conformance suite
#      against SupabaseStore, the public form's calls with the anon key, and
#      moving data in and out (storage switch, backup restore and rollback,
#      backup back into memory and IndexedDB; Supabase's sign-in and file
#      storage services are stood in for by the tests).
#      Without PostgREST, only the cross-checks run. PostgREST is limited to
#      1000 rows per request, as Supabase is by default.
#
# Needs: PostgreSQL 15+ server binaries (initdb, pg_ctl, postgres) and psql.
# Nothing here touches a real Supabase project.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
KEEP=0
[ "${1:-}" = "--keep" ] && KEEP=1

find_pg_bin() {
  if [ -n "${PG_BIN:-}" ]; then echo "$PG_BIN"; return; fi
  if command -v pg_config >/dev/null 2>&1 && [ -x "$(pg_config --bindir)/initdb" ]; then pg_config --bindir; return; fi
  local d
  d="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$d" ]; then echo "$d"; return; fi
  dirname "$(command -v initdb)"
}

WORK=""
PGRST_PID=""
as_pg() {
  if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi
}
cleanup() {
  local status=$?
  if [ -n "$PGRST_PID" ]; then kill "$PGRST_PID" 2>/dev/null || true; wait "$PGRST_PID" 2>/dev/null || true; fi
  if [ -n "$WORK" ] && [ "$KEEP" = "0" ]; then
    as_pg "$PG_BIN/pg_ctl" -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true
    rm -r -- "$WORK"
  fi
  exit $status
}
trap cleanup EXIT

PG_BIN="$(find_pg_bin)"
PSQL="${PSQL:-$PG_BIN/psql}"
[ -x "$PSQL" ] || PSQL="$(command -v psql)"

if [ -n "${SCHOLA_TEST_DATABASE_URL:-}" ]; then
  DB_URL="$SCHOLA_TEST_DATABASE_URL"
  echo "Using the database in SCHOLA_TEST_DATABASE_URL."
else
  PORT="${SCHOLA_TEST_PG_PORT:-54329}"
  WORK="$(mktemp -d /tmp/schola-pgtest.XXXXXX)"
  chmod 755 "$WORK"
  [ "$(id -u)" = "0" ] && chown postgres "$WORK"
  echo "Starting a temporary PostgreSQL ($("$PG_BIN/postgres" --version)) on port $PORT in $WORK"
  as_pg "$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >"$WORK/initdb.log" 2>&1
  as_pg "$PG_BIN/pg_ctl" -D "$WORK/data" -l "$WORK/server.log" -w \
    -o "-p $PORT -k $WORK -c listen_addresses=localhost -c max_connections=60 -c wal_level=logical" start >/dev/null
  DB_URL="postgresql://postgres@localhost:$PORT/postgres"
fi

run_sql_file() {
  "$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$1"
}

echo "Applying the Supabase stand-in, the migrations and the test helpers..."
run_sql_file "$HERE/db/supabase-stub.sql" >/dev/null
for f in $(ls "$ROOT/supabase/migrations/"*.sql | sort); do
  echo "  $(basename "$f")"
  run_sql_file "$f" >/dev/null
done
run_sql_file "$HERE/db/test-helpers.sql" >/dev/null

PASS=0

# Projects set up with an older version run supabase/updates/*.sql instead of the
# newest migrations. A second database takes that road; afterwards both must be alike.
echo "── a version 1 project, brought up to date with supabase/updates (2, 3, 4, 5, 6, then 7)"
UPD_DB="schola_update_check"
UPD_URL="$(echo "$DB_URL" | sed -E 's#/[^/?]+(\?.*)?$#/'"$UPD_DB"'\1#')"
"$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $UPD_DB" -c "create database $UPD_DB" 2>/dev/null
on_old() { "$PSQL" "$UPD_URL" -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }
on_old -f "$HERE/db/supabase-stub.sql" >/dev/null 2>&1
for f in $(ls "$ROOT/supabase/migrations/"*.sql | sort); do
  [[ "$(basename "$f")" < "20261226" ]] && on_old -f "$f" >/dev/null
done
on_old -f "$HERE/db/update-before.sql" >/dev/null
if EARLY="$(on_old -f "$ROOT/supabase/updates/schola-update-3.sql" 2>&1)"; then echo "FAILED: update 3 ran without update 2"; exit 1; fi
echo "$EARLY" | grep -q "Run the update to version 2 first. Nothing was changed" || { echo "$EARLY"; echo "FAILED: unclear message when update 2 is missing"; exit 1; }
echo "   ok - update 3 asks for update 2 first"
on_old -f "$ROOT/supabase/updates/schola-update-2.sql" >/dev/null
on_old -f "$ROOT/supabase/updates/schola-update-3.sql" >/dev/null
on_old -f "$ROOT/supabase/updates/schola-update-4.sql" >/dev/null
on_old -f "$ROOT/supabase/updates/schola-update-5.sql" >/dev/null
on_old -f "$ROOT/supabase/updates/schola-update-6.sql" >/dev/null 2>&1
on_old -f "$ROOT/supabase/updates/schola-update-7.sql" >/dev/null
OUT="$(on_old -f "$HERE/db/update-after.sql" 2>&1)" || { echo "$OUT"; echo "FAILED: records after the update"; exit 1; }
echo "$OUT" | grep 'ok - ' | sed -E 's/^.*NOTICE: +/   /'
PASS=$((PASS + $(echo "$OUT" | grep -c 'ok - ')))
if AGAIN="$(on_old -f "$ROOT/supabase/updates/schola-update-7.sql" 2>&1)"; then echo "FAILED: the update ran twice"; exit 1; fi
echo "$AGAIN" | grep -q "nothing to update. Nothing was changed" || { echo "$AGAIN"; echo "FAILED: unclear message when the update runs twice"; exit 1; }
echo "   ok - running the update again changes nothing and says so"
schema_of() { "$PG_BIN/pg_dump" "$1" --schema=public --schema-only --no-owner | grep -v '^\\\(un\)\?restrict ' ; "$PSQL" "$1" -X -t -A -c "select role, permission from public.schola_role_permissions order by 1, 2" -c "select role, label, scope from public.schola_roles order by 1"; }
# (the test helpers live in their own schema, so they do not show up here)
diff <(schema_of "$DB_URL") <(schema_of "$UPD_URL") > "${WORK:-/tmp}/update.diff" || { head -40 "${WORK:-/tmp}/update.diff"; echo "FAILED: an updated project differs from a new one"; exit 1; }
echo "   ok - an updated project has the same tables, rules and roles as a new one"
PASS=$((PASS + 3))
"$PSQL" "$DB_URL" -X -q -c "drop database $UPD_DB"

for f in $(ls "$HERE/db/"*.test.sql | sort); do
  echo "── $(basename "$f")"
  OUT="$("$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" 2>&1)" || { echo "$OUT" | sed 's/^/   /'; echo "FAILED in $(basename "$f")"; exit 1; }
  N="$(echo "$OUT" | grep -c 'ok - ' || true)"
  PASS=$((PASS + N))
  echo "$OUT" | grep 'ok - ' | sed -E 's/^.*NOTICE: +/   /'
done

echo "── concurrency: 12 people at once for an offering with 3 places"
bash "$HERE/db/concurrency.sh" "$PSQL" "$DB_URL"
PASS=$((PASS + 1))

echo "SQL tests passed: $PASS checks."

POSTGREST="${POSTGREST_BIN:-$(command -v postgrest || true)}"
export SCHOLA_TEST_DATABASE_URL="$DB_URL"
export SCHOLA_TEST_PSQL="$PSQL"
if [ -n "$POSTGREST" ] && [ -x "$POSTGREST" ]; then
  PGRST_PORT="${SCHOLA_TEST_POSTGREST_PORT:-54330}"
  SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  AUTH_URL="$(echo "$DB_URL" | sed -E 's#postgresql://[^@]*@#postgresql://authenticator:schola-local-test-only@#')"
  PGRST_DB_URI="$AUTH_URL" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" \
    PGRST_SERVER_PORT="$PGRST_PORT" PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_POOL=10 PGRST_DB_MAX_ROWS=1000 \
    "$POSTGREST" >"${WORK:-/tmp}/postgrest.log" 2>&1 &
  PGRST_PID=$!
  for _ in $(seq 1 50); do
    curl -s -o /dev/null "http://127.0.0.1:$PGRST_PORT/" && break
    sleep 0.2
  done
  echo "PostgREST ($("$POSTGREST" --version 2>/dev/null | head -n 1)) is running on port $PGRST_PORT."
  export SCHOLA_TEST_POSTGREST_URL="http://127.0.0.1:$PGRST_PORT"
  export SCHOLA_TEST_JWT_SECRET="$SECRET"
else
  echo "PostgREST not found (set POSTGREST_BIN): the SupabaseStore conformance run is skipped."
fi

echo "Running the vitest suites that need the database..."
# One file at a time: several of them empty and refill the same tables.
(cd "$ROOT" && npx vitest run tests/supabase --no-file-parallelism)

if [ "$KEEP" = "1" ]; then
  echo "Left running: $DB_URL"
  [ -n "$PGRST_PID" ] && echo "PostgREST pid $PGRST_PID (stop it with: kill $PGRST_PID)" && PGRST_PID=""
fi
