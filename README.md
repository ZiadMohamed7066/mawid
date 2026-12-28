# Mawid · موعد

**Multi-tenant appointment booking for clinics in the Gulf and Egypt, in Arabic and English.**

[![CI](https://github.com/ZiadMohamed7066/mawid/actions/workflows/ci.yml/badge.svg)](https://github.com/ZiadMohamed7066/mawid/actions/workflows/ci.yml)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![WCAG 2.2 AA](https://img.shields.io/badge/WCAG-2.2%20AA-0F766E)

Each clinic gets a private workspace: services, doctors, working hours and a live calendar. Patients book
from the clinic's public page in Arabic (right-to-left) or English, with no account, and manage their visit
from a signed link in their email.

**A patient books in Arabic (left) and the clinic's dashboard updates live (right):**

![A patient books on the public page and the booking appears live on the clinic dashboard](docs/screenshots/live-booking.gif)

| Clinic dashboard (Arabic): Hijri date, one-tap WhatsApp | Week view (Dubai clinic): drag a visit to move it |
|---|---|
| ![Arabic dashboard for a Riyadh clinic](docs/screenshots/dashboard-ar.png) | ![Week calendar for a Dubai clinic](docs/screenshots/week-en.png) |
| **Public booking page:** prices in SAR, Hijri date | **The patient's own page**, from the link in their email |
| ![Arabic booking page](docs/screenshots/booking-ar.png) | ![Patient manage page](docs/screenshots/manage-en.png) |

## Highlights

- **Built for the region.** Arabic and English with full RTL layout; clinic timezones (Riyadh, Dubai, Doha,
  Cairo, including Egypt's summer time); prices in SAR, AED, QAR or EGP; Hijri (Umm al-Qura) dates for Gulf
  clinics; each clinic's own working week and split shifts; a one-tap WhatsApp reminder for staff.
- **Clinics can't see each other's data.** A Prisma Client extension adds the current clinic to every query.
  A query that forgets the filter still stays inside its clinic, and one with no clinic set fails instead of
  running unfiltered. Tested against the real database, including with the extension switched off.
- **No double-booking, even under a race.** A PostgreSQL exclusion constraint rejects overlapping visits for a
  doctor, so two patients clicking the same slot at the same moment can't both get it.
- **Live calendar.** New bookings, cancellations and moves appear on every open dashboard instantly
  (Server-Sent Events), with drag-and-drop or keyboard rescheduling in a week view.
- **Patients need no account.** Each email carries an HMAC-signed link to view, move or cancel the visit;
  links expire a week after the visit.
- **Accessible.** WCAG 2.2 AA: full keyboard use (including moving visits), screen-reader announcements, and
  an automated axe check on every key page in both languages.
- **Production-ready.** Docker images behind Caddy (automatic HTTPS), rate limiting, security headers, JSON
  logs, health and readiness checks, clean shutdown, nightly backups with a tested restore, and tagged releases.

## Try it

**One command** (needs Docker): builds the production images and runs the whole platform in demo mode.

```bash
./deploy/try-it.sh
```

Open **https://localhost:8443/en/login** and pick a demo clinic. No sign-up needed:

| Demo clinic | City | Working week |
|---|---|---|
| Riyadh Smile Dental | Riyadh | Sunday–Thursday, morning and evening shifts |
| Al Waha Family Clinic | Dubai | Monday–Friday |
| Nile Dental Clinic | Cairo | Saturday–Thursday |

Emails the app sends land in a local inbox at http://localhost:8026. Stop it with `./deploy/try-it.sh down`.

## Architecture

A **modular monolith**: one NestJS application split into feature modules, simpler to run and reason about
than services at this size, with clear seams if a module ever needs to move out.

```mermaid
flowchart LR
  Browser -->|HTTPS| Caddy
  Caddy --> Web["Next.js<br/>pages in /ar and /en"]
  Web -->|"/api/* proxy<br/>same-origin cookie"| API["NestJS API<br/>auth · services · staff<br/>appointments · public · demo"]
  API --> PG[("PostgreSQL<br/>no-overlap constraint")]
  API --> Redis[("Redis")]
  Redis --> Worker["BullMQ worker<br/>confirmations, reminders"]
  Worker --> Mail["Email (SMTP)"]
  API -.->|Server-Sent Events| Web
  Backup["Nightly backup"] --> PG
```

| Layer | Technology |
|---|---|
| API | NestJS 12 (TypeScript, ES modules), Zod validation |
| Data | PostgreSQL 17, Prisma 6 |
| Jobs | Redis, BullMQ (reminders, nightly demo reset) |
| Web | Next.js 16 (App Router), React 19, Tailwind CSS 4 |
| Dates | Luxon (API), the built-in `Intl` API (web) |
| Tests | Vitest + Supertest against real Postgres and Redis; Node's test runner; Playwright + axe |
| Delivery | Docker, Caddy, GitHub Actions |

```
api/            NestJS API: src/<feature>/ (module, controller, service, schemas), prisma/, test/
web/            Next.js app: src/app/[lang]/ (pages), dictionaries/ (ar, en), e2e/ (browser tests)
deploy/         production Compose stack, Caddyfile, backups, runbook
docs/adr/       architecture decision records
```

## Engineering decisions

1. **Isolation in the data layer, not in every query.** A per-request scope (`AsyncLocalStorage`) is set by
   the auth guard or the public route; the Prisma extension reads it. The few cross-clinic operations
   (sign-in, the reminder worker) are explicit through `acrossTenants()`. See
   [ADR 0002](docs/adr/0002-tenant-isolation.md).
2. **Double-booking prevented twice.** The app only offers free slots, and the database enforces
   `EXCLUDE USING gist ("staffId" WITH =, tstzrange("startsAt","endsAt") WITH &&)`.
3. **Time on the clinic's clock.** Times are stored in UTC; slots are computed in the clinic's timezone, and
   moves are sent as the clinic's wall clock (`date + HH:mm`), so the browser never does timezone math and
   daylight-saving days work (tested on Egypt's 23- and 25-hour days).
4. **Live updates with Server-Sent Events, not WebSockets.** Updates only flow to the browser; SSE is built
   into NestJS and browsers, passes the same proxy and cookie, and reconnects by itself. Streams close on
   shutdown, so a deploy never waits for open dashboards.
5. **Reminders that survive outages.** Reminders are delayed BullMQ jobs keyed by appointment, so a move or
   cancel replaces or removes them. A booking still succeeds when the queue is down, and an hourly job puts
   back any reminder that is missing.
6. **Signed links instead of patient accounts.** HMAC with its own key, compared in constant time; nothing to
   store, and a wrong link gets the same 404 as a missing visit.
7. **Security basics everywhere.** scrypt password hashes, constant-time login, httpOnly cookies, roles
   re-read on every request, Zod validation on every endpoint, per-user and per-IP rate limits, and a proxy
   setup where clients can't fake their IP address.
8. **i18n without a library.** The `[lang]` route segment and typed dictionaries: the build fails if a
   translation is missing.

More decisions, with the options considered: [docs/adr](docs/adr/).

## Quality

Every pull request runs four CI jobs, and `main` only accepts changes that pass them:

| Job | What it checks |
|---|---|
| `api` | lint, types, unit tests, end-to-end tests against real PostgreSQL and Redis, build |
| `web` | lint, types (with generated route types), unit tests, production build |
| `browser` | Playwright flows in Arabic and English (booking, patient self-service, keyboard rescheduling, demo login, Gulf features), each page checked with axe for WCAG 2.2 AA |
| `stack` | builds the production images, starts the full stack behind HTTPS, backs up and restores the database, and checks the API shuts down cleanly |

## Run it for development

You need **Node.js 26** and **Docker**.

```bash
docker compose up -d                 # PostgreSQL (port 5433), Redis, Mailpit (emails at http://localhost:8025)

cd api
cp .env.example .env
npm ci
npx prisma migrate dev               # creates the tables
npm run seed                         # optional: the three demo clinics
npm run start:dev                    # API on http://localhost:3001

cd ../web                            # in a second terminal
npm ci
npm run dev                          # app on http://localhost:3000
```

Demo logins: `owner@riyadh.mawid.demo`, `owner@dubai.mawid.demo`, `owner@cairo.mawid.demo` (password
`password123`; `npm run seed` lists every account). Set `DEMO_MODE=true` in `api/.env` for the one-click demo
buttons and the nightly reset.

### Tests

```bash
(cd api && npm test && npm run test:e2e)    # unit, then end to end (needs docker compose up)
(cd web && npm test && npm run test:e2e)    # unit, then browser tests (starts the app if it isn't running)
```

## Deployment

One server with Docker Compose: Caddy (HTTPS), the web app, the API, PostgreSQL, Redis and a nightly
backup. Pushing a version tag (`v1.2.0`) builds the images and deploys them; rolling back means deploying
the previous tag. [`deploy/RUNBOOK.md`](deploy/RUNBOOK.md) covers server setup, releases, rollback, backups,
restore and monitoring.
