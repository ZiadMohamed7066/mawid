#!/bin/sh
# One database backup. Run by cron every night; run it by hand with:
#   docker compose -f docker-compose.prod.yml exec backup backup.sh
# Connection settings come from PGHOST, PGUSER, PGPASSWORD, PGDATABASE.
set -eu

dir=/backups
keep="${BACKUP_KEEP_DAYS:-14}"
file="$dir/mawid-$(date +%Y%m%d-%H%M%S).dump"

fail() {
  echo "backup: FAILED: $1" >&2
  # Tell the monitor it failed, so you get an alert now instead of a missed-ping alert tomorrow.
  [ -n "${BACKUP_PING_URL:-}" ] && wget -q -O /dev/null "$BACKUP_PING_URL/fail" || true
  exit 1
}

mkdir -p "$dir"
# Custom format: compressed, and pg_restore can restore one table if ever needed.
pg_dump --format=custom --no-owner --file="$file.part" || fail "pg_dump"
# A dump that pg_restore cannot read is not a backup.
pg_restore --list "$file.part" > /dev/null || fail "dump is unreadable"
mv "$file.part" "$file"
echo "backup: wrote $file ($(du -h "$file" | cut -f1))"

find "$dir" -name 'mawid-*.dump' -mtime +"$keep" -delete
echo "backup: kept $(ls "$dir"/mawid-*.dump | wc -l) dump(s), newest $keep days"

# Off the server: a backup on the same disk dies with the disk.
if [ -n "${RCLONE_REMOTE:-}" ]; then
  rclone copy "$file" "$RCLONE_REMOTE" || fail "upload to $RCLONE_REMOTE"
  rclone delete --min-age "${keep}d" "$RCLONE_REMOTE" || fail "pruning $RCLONE_REMOTE"
  echo "backup: copied to $RCLONE_REMOTE"
else
  echo "backup: WARNING: RCLONE_REMOTE is empty, the backup only exists on this server"
fi

[ -n "${BACKUP_PING_URL:-}" ] && wget -q -O /dev/null "$BACKUP_PING_URL" || true
echo "backup: done"
