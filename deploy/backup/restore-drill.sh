#!/bin/sh
# Restore drill: proves the newest backup can really be restored. It touches nothing live:
# it restores into a throwaway database, compares row counts with the live one, then drops it.
#   docker compose -f docker-compose.prod.yml exec backup restore-drill.sh [file.dump]
set -eu

file="${1:-$(ls -t /backups/mawid-*.dump | head -1)}"
drill=mawid_restore_drill
echo "drill: restoring $file into $drill"

psql -q -d postgres -c "DROP DATABASE IF EXISTS $drill" -c "CREATE DATABASE $drill"
pg_restore --no-owner --exit-on-error -d "$drill" "$file"

# Same tables, same number of rows. (Rows written after the backup make live counts higher, never lower.)
tables=$(psql -At -d "$drill" -c "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1")
status=0
printf '%-24s %10s %10s\n' table backup live
for t in $tables; do
  restored=$(psql -At -d "$drill" -c "SELECT count(*) FROM \"$t\"")
  live=$(psql -At -d "$PGDATABASE" -c "SELECT count(*) FROM \"$t\"")
  mark=""
  [ "$restored" -gt "$live" ] && { mark="  <-- more rows than live?"; status=1; }
  printf '%-24s %10s %10s%s\n' "$t" "$restored" "$live" "$mark"
done
# The no-double-booking rule must come back too: without it two patients could get the same slot.
psql -At -d "$drill" -c "SELECT conname FROM pg_constraint WHERE conname='Appointment_no_overlap'" \
  | grep -q Appointment_no_overlap || { echo "drill: Appointment_no_overlap constraint missing"; status=1; }

psql -q -d postgres -c "DROP DATABASE $drill"
[ "$status" -eq 0 ] && echo "drill: OK, backup restores cleanly" || echo "drill: FAILED"
exit "$status"
