# Nightly database backup: pg_dump (same major version as the database) + rclone to copy it off the server.
FROM postgres:17-alpine
RUN apk add --no-cache rclone tzdata
COPY backup.sh restore-drill.sh restore.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore-drill.sh /usr/local/bin/restore.sh \
  && echo "0 2 * * * /usr/local/bin/backup.sh >> /proc/1/fd/1 2>&1" > /etc/crontabs/root
# Runs crond in the foreground: a backup at 02:00 Cairo time every night (TZ is set by compose).
CMD ["crond", "-f", "-l", "8"]
