#!/usr/bin/env bash
# Concurrency test for submit_public_registration: many people press "Register"
# at the same moment for an offering with 3 places. Exactly 3 may be enrolled;
# everyone else is waitlisted with distinct positions 1..N. The same person
# submitting twice at once gets only one place. Fictional names only.
#   usage: concurrency.sh <psql> <database url>
set -euo pipefail
PSQL="$1"
DB="$2"
q() { "$PSQL" "$DB" -X -q -t -A -v ON_ERROR_STOP=1 -c "$1"; }

q "select schola_test.seed_settings();" >/dev/null
OFFERING="$(q "select schola_test.make_offering('Concurrency Test Class', 3);" | tail -n 1)"
TWIN="$(q "select schola_test.make_offering('Concurrency Twin Class', 10);" | tail -n 1)"

submit() {
  "$PSQL" "$DB" -X -q -t -A -v ON_ERROR_STOP=1 \
    -c "begin; select schola_test.anon(); select public.submit_public_registration(schola_test.form('Racer', 'Number$1', 'racer$1@example.org', null, '[\"$2\"]'))->>'ok'; commit;" \
    >/dev/null
}

PIDS=()
for i in $(seq 1 12); do
  submit "$i" "$OFFERING" &
  PIDS+=($!)
done
# The same person twice at the same moment, for another offering.
submit "twin" "$TWIN" &
PIDS+=($!)
submit "twin" "$TWIN" &
PIDS+=($!)
for p in "${PIDS[@]}"; do wait "$p"; done

ENROLLED="$(q "select count(*) from public.enrollments where offering_id = '$OFFERING' and status = 'enrolled';")"
WAITLISTED="$(q "select count(*) from public.enrollments where offering_id = '$OFFERING' and status = 'waitlisted';")"
POSITIONS="$(q "select string_agg(waitlist_position::text, ',' order by waitlist_position) from public.enrollments where offering_id = '$OFFERING' and status = 'waitlisted';")"
TWINS="$(q "select count(*) from public.enrollments where offering_id = '$TWIN' and status <> 'cancelled';")"
TWIN_PEOPLE="$(q "select count(*) from public.people where last_name = 'Numbertwin';")"

echo "   enrolled=$ENROLLED waitlisted=$WAITLISTED positions=$POSITIONS same-person-places=$TWINS same-person-records=$TWIN_PEOPLE"

# Clean up what was committed.
q "delete from public.audit where summary like '%Racer Number%';
   delete from public.enrollments where offering_id in ('$OFFERING', '$TWIN');
   delete from public.registrations r where not exists (select 1 from public.enrollments e where e.registration_id = r.id);
   delete from public.people where first_name = 'Racer';
   delete from public.offerings where id in ('$OFFERING', '$TWIN');
   delete from public.settings;" >/dev/null

[ "$ENROLLED" = "3" ] && [ "$WAITLISTED" = "9" ] && [ "$POSITIONS" = "1,2,3,4,5,6,7,8,9" ] \
  && [ "$TWINS" = "1" ] && [ "$TWIN_PEOPLE" = "1" ] \
  || { echo "FAILED: concurrent submissions overbooked or duplicated"; exit 1; }
echo "   ok - no overbooking, distinct waitlist positions, one place and one person record for a double submission"
