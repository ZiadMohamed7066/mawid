#!/bin/sh
# Disaster recovery: replace the LIVE database with a backup. Stop the API first (see RUNBOOK.md):
#   docker compose -f docker-compose.prod.yml stop api web
#   docker compose -f docker-compose.prod.yml exec backup restore.sh /backups/mawid-YYYYMMDD-HHMMSS.dump --yes
#   docker compose -f docker-compose.prod.yml up -d
set -eu

file="${1:-}"
[ -f "$file" ] || { echo "usage: restore.sh <file.dump> --yes   (files: ls /backups)"; exit 1; }
[ "${2:-}" = "--yes" ] || { echo "This replaces every row in $PGDATABASE with $file. Add --yes to go on."; exit 1; }

pg_restore --list "$file" > /dev/null || { echo "restore: $file is unreadable"; exit 1; }
echo "restore: replacing $PGDATABASE with $file"
# One transaction: if anything fails, the database stays exactly as it was.
pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error -d "$PGDATABASE" "$file"
echo "restore: done. Start the app again: docker compose -f docker-compose.prod.yml up -d"
