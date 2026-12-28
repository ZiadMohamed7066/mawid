# ADR-0003: One VPS with Docker Compose for the pilot

**Status:** Accepted
**Date:** 2026-12-28
**Deciders:** Project owner

## Context
Mawid is a NestJS API, a Next.js web app, PostgreSQL 17, Redis (BullMQ jobs, and later rate-limit
counts) and SMTP. It isn't deployed yet. The next goal is a pilot with 2–3 clinics in Cairo.

Constraints:
- solo developer;
- the lowest possible monthly cost before anyone pays;
- patient data that must be backed up and restorable;
- the in-process live updates (ADR-0004), which assume one API process.

There's no domain or server yet.

## Decision
Run everything on **one small VPS** (Hetzner CX22 class, about €4–5 a month, EU region close to Egypt;
or DigitalOcean Frankfurt) with **Docker Compose**:

- caddy (automatic HTTPS), web, api, postgres, redis;
- a backup container: nightly `pg_dump` to off-box storage (Hetzner Storage Box or Backblaze B2),
  kept 14 days.

Images are built by GitHub Actions and pushed to GHCR. Deploying a tag means: SSH in,
`docker compose pull && up -d`, then check `/ready`. Rollback means deploying the previous tag. Staging
is a second compose project on the same box.

The API port is never published: only Caddy is reachable, so `trust proxy` hops stay correct and the
`X-Forwarded-For` header can't be faked.

## Options Considered

### Option A: One VPS + Docker Compose (chosen)
| Dimension | Assessment |
|---|---|
| Complexity | Medium: we own the OS updates, backups and monitoring |
| Cost | ~€5–10/month all-in |
| Scalability | Vertical only, which is plenty for a pilot (one box handles thousands of bookings a day) |
| Team familiarity | High: the same compose file as local development |

**Pros:** cheapest; prod looks like local; no vendor lock-in; full control over the data's location.
**Cons:** we run backups, OS patches and monitoring ourselves; one box means one point of failure
(mitigated by backups, a restore drill and a fast rollback).

### Option B: Managed PaaS (Railway, Render, Fly.io)
| Dimension | Assessment |
|---|---|
| Complexity | Low |
| Cost | ~$20–50/month once Postgres and Redis are managed; grows with usage |
| Scalability | Easy horizontal scaling, which would force ADR-0004's Redis pub/sub early |
| Team familiarity | Medium |

**Pros:** no server care; managed database backups; deploy on push.
**Cons:** several times the cost before revenue; data location less clear; cold starts on cheap tiers
break SSE.

### Option C: AWS in the Gulf (UAE or Bahrain region)
| Dimension | Assessment |
|---|---|
| Complexity | High: VPC, RDS, ElastiCache, ECS or EC2, IAM |
| Cost | ~$80+/month for a minimal managed setup |
| Scalability | Best |
| Team familiarity | Low |

**Pros:** data stays in the Gulf, which matters for Gulf clinics' data rules; managed everything.
**Cons:** cost and complexity far beyond a pilot.

## Trade-off Analysis
For a pilot, cost and speed beat scale. A is the cheapest and closest to how the app already runs
locally. Its weak spots, backups and a single box, are covered by a nightly off-box dump, a tested
restore and tag-based rollback. B buys convenience at 4–10× the cost. C answers a Gulf data-residency
question that no pilot clinic has asked yet.

## Consequences
- Easier: identical local and production setups; predictable cost.
- Harder: we own patching, disk space, backup checks and alerts. Keep a runbook (`deploy/RUNBOOK.md`).
- Revisit: when a Gulf clinic requires in-country data (then Option C, or a Gulf VPS), when one box
  can't keep up, or when we need a second API instance (ADR-0004).

## Action Items
1. [ ] Buy a domain and a VPS (owner). Until then, everything below is built and tested locally.
2. [ ] `api/Dockerfile` and `web/Dockerfile` (Next `output: 'standalone'`), multi-stage, non-root.
3. [ ] `deploy/docker-compose.prod.yml` with caddy, web, api, postgres, redis and backup;
   `prisma migrate deploy` as a one-shot step.
4. [ ] `.github/workflows/deploy.yml`: build to GHCR on a tag, deploy over SSH, smoke-test `/ready`.
5. [ ] Uptime check on `/ready` (free tier), error tracking (GlitchTip or the Sentry free tier).
6. [ ] Restore drill into staging; write it into `deploy/RUNBOOK.md`.
7. [ ] Test a clean SIGTERM shutdown in the container (couldn't be tested on Windows).
