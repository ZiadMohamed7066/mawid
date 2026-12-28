# Mawid runbook

How to run Mawid in production: one Linux server running Docker Compose (see `docs/adr/0003-hosting.md`).

```
Internet ──443──▶ Caddy (HTTPS) ──▶ web (Next.js) ──/api──▶ api (NestJS) ──▶ PostgreSQL
                                                                 └────────▶ Redis (reminder jobs)
                  backup (nightly pg_dump ──▶ off-server storage)
```

Only Caddy is reachable from outside. All commands below run in `/opt/mawid` on the server, where
`docker compose` means `docker compose -f docker-compose.prod.yml`.

## 1. First-time setup

1. **Server**: Ubuntu 24.04, 2 vCPU / 4 GB RAM is plenty for the pilot (e.g. Hetzner CX22).
2. **Docker**: `curl -fsSL https://get.docker.com | sh`, then add the deploy user to the `docker` group.
3. **Firewall**: allow only SSH, HTTP and HTTPS.
   ```
   ufw default deny incoming && ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw enable
   ```
   SSH: key login only (`PasswordAuthentication no` in `/etc/ssh/sshd_config`).
4. **DNS**: an `A` record for the domain pointing at the server's IP. Caddy needs it to get the certificate.
5. **Files**: copy `docker-compose.prod.yml`, `Caddyfile` and `.env.example` to `/opt/mawid`, then
   `cp .env.example .env && chmod 600 .env` and fill it in. Make each secret with `openssl rand -hex 32`.
6. **Registry login** (the images are private): `docker login ghcr.io` with a GitHub token that has
   `read:packages`.
7. **Start**: `docker compose up -d --wait`. Migrations run first, then the API, then the web app.
8. **Check**: `curl https://<domain>/api/ready` answers `"status":"ok"` with database and redis `up`.

## 2. Deploy a new version

Push a tag from your machine: `git tag v1.2.0 && git push origin v1.2.0`.
The **Deploy** workflow builds the images, pushes them to `ghcr.io`, updates `TAG` in the server's `.env`,
pulls, restarts and checks `/api/ready`. New database migrations run automatically before the API starts.

By hand on the server: set `TAG=v1.2.0` in `.env`, then `docker compose pull && docker compose up -d --wait`.

The API runs as one instance, so a restart means **about 5 seconds** of failed requests. Deploy outside
clinic hours when possible.

## 3. Roll back

Run the **Deploy** workflow by hand (Actions → Deploy → Run workflow) with the previous tag. Or on the server:
set the previous `TAG` in `.env` and `docker compose up -d --wait`. Tested: about 20 seconds.

A migration is not undone by a rollback. Write migrations so the previous version still works with the new
schema (add columns first, remove them a release later).

## 4. Backups

- **When**: every night at 02:00 Cairo time, by the `backup` service.
- **Where**: `/backups` in the `backups` volume (14 days), and a copy in `RCLONE_REMOTE` (Backblaze B2).
- **Alert**: set `BACKUP_PING_URL` to a healthchecks.io check (free). It emails you when a night is missed
  or a backup fails.
- **Run one now**: `docker compose exec backup backup.sh`
- **List them**: `docker compose exec backup ls -l /backups`

### Restore drill (monthly, touches nothing live)

```
docker compose exec backup restore-drill.sh
```
It restores the newest backup into a throwaway database, compares the row counts of every table with the
live database, checks the no-double-booking constraint, and drops the copy. It must end with
`drill: OK, backup restores cleanly`.

### Disaster recovery (replace the live database)

```
docker compose stop api web
docker compose exec backup ls -l /backups          # pick the file
docker compose exec backup restore.sh /backups/mawid-YYYYMMDD-HHMMSS.dump --yes
docker compose up -d --wait
```
The restore runs in one transaction: if it fails, the database is left as it was. A backup kept only off
the server: `docker compose exec backup rclone copy "$RCLONE_REMOTE/<file>" /backups/` first.
Tested: database wiped, restored, identical data, about 15 seconds.

## 5. Monitoring

- **Uptime**: UptimeRobot or Better Stack (free) on `https://<domain>/api/ready` every minute, alert by
  email.
- **Backups**: the healthchecks.io check above.
- **Logs**: `docker compose logs -f api` (one JSON object per line), `docker compose logs -f caddy`.
- **Status**: `docker compose ps` shows every service and its health.

## 6. Email

Mail goes out through an SMTP provider (`SMTP_*` in `.env`). The sender domain needs these DNS records, or
reminders land in spam:

- **SPF**: a `TXT` record that includes the provider, e.g. `v=spf1 include:spf.brevo.com ~all`.
- **DKIM**: the `TXT`/`CNAME` records the provider gives you.
- **DMARC**: `_dmarc` `TXT` record, start with `v=DMARC1; p=none; rua=mailto:<you>`, move to
  `p=quarantine` after two clean weeks.

## 7. Before running more than one API instance

Live dashboard updates and rate-limit counts are kept in the API process. A second instance needs them
moved to Redis first (`docs/adr/0004-live-updates.md`). Until then, keep exactly one `api` container.

## 8. Test the production setup on a laptop

```
cd deploy
docker compose -f docker-compose.prod.yml -f docker-compose.localtest.yml --env-file localtest.env up -d --build --wait
```
`localtest.env` needs `DOMAIN=localhost` plus the secrets. The site is at https://localhost:8443 and its
emails at http://localhost:8026. The browser tests can run against it:
`E2E_BASE_URL=https://localhost:8443 MANAGE_SECRET=<same as the stack> npx playwright test` (in `web/`).
