# Mawid · موعد

**Online appointment booking for clinics — Arabic & English, built for Egypt and the Gulf.**

Clinics sign up and get their own private workspace. They add services and staff working hours,
and patients book through a public page in Arabic (RTL) or English — no account needed.
Patients get an email reminder before their visit.

![Arabic dashboard](docs/dashboard-ar.png)

---

## Phase 1 — what works today

- **Multi-tenant**: every clinic's data is isolated (tested: clinic B gets `404` on clinic A's data)
- **Auth**: signup creates the clinic + owner; login with an httpOnly cookie (JWT); roles **Owner / Admin / Staff** (staff get `403` on owner-only actions)
- **Services**: name in Arabic and English, duration, price (shown as EGP / SAR / AED / QAR by the clinic's city)
- **Staff & working hours**: weekly schedule per staff member
- **Availability engine**: free slots computed in the clinic's timezone (Cairo, Riyadh, Dubai, Doha — including Egypt's summer time)
- **Public booking page** `/{ar|en}/c/{clinic-link}`: pick service → specialist → day → time → book
  - the clinic only types its name: the link is made from it (`Nile Dental Clinic` → `nile-dental-clinic`, `-3fa2` added if taken, `clinic-3fa2` for an Arabic-only name), or it picks its own
  - switching language keeps everything the patient chose and typed (a draft in `sessionStorage`, gone when the tab closes)
- **No double-booking, ever**: a PostgreSQL exclusion constraint rejects overlapping appointments, even when two patients click the same slot at the same moment (tested with concurrent requests)
- **Dashboard**: appointments per day, change status (booked / confirmed / done / no-show / cancelled)
- **Email reminders**: a BullMQ background job sends a bilingual reminder 24h before; cancelling removes it
- **Full Arabic / English** with RTL layout, one click to switch

## Phase 2 — in progress

- [x] **Live calendar**: the dashboard updates the moment a patient books or a status changes, with no refresh (Server-Sent Events, "Live" badge, auto-reconnect)
  - each event carries the changed appointment, so only that row updates (no reload of the day)
  - a new booking is highlighted and announced with a toast (also for other days), read out by screen readers
  - if the API restarts, the dashboard reconnects by itself (the browser gives up after an error response, so the page retries every 5 s)
- [x] **Week view + drag-and-drop reschedule** (dashboard; on phones the grid scrolls sideways)
  - one doctor's week (Saturday first) as a time grid; working hours are white, the rest grey
  - drag an upcoming visit to another time or day (snaps to 15 minutes); owners, admins and staff can all do it
  - the server checks it: inside the doctor's working hours, not in the past, no overlap (the same database constraint as booking)
  - the patient gets a bilingual "your appointment was moved" email, the 24h reminder moves with it, and other open dashboards update live
  - works right-to-left in Arabic and across Egypt's summer-time change (the browser sends "date + HH:mm" on the clinic's clock; the API converts it)
  - no mouse needed: Tab to a visit, arrow keys move it (15 minutes / a day, following the reading direction), Enter saves, Escape cancels
  - the week can start on Saturday, Sunday or Monday (remembered in that browser)
- [x] **Patients manage their own booking**: every email (confirmation, reminder, "moved") has a link to cancel or pick a new time
  - the link is `/{lang}/manage/{appointment}/{token}`, where the token is an HMAC of the appointment id: nothing stored, and it can't be guessed for another appointment (a wrong token gets the same 404 as a missing appointment)
  - only upcoming booked/confirmed visits can be changed, and only to a free slot (same rules as booking); cancelling asks first
  - the clinic's dashboard shows "Patient cancelled" / "Patient changed the time" live
- [x] **Errors in the page's language**: the API's messages are English (for developers); the web app shows a translated message chosen by HTTP status, with specific wording where it helps (wrong login, email already used, invalid phone)
- [x] **Accessibility (WCAG 2.2 AA work)**, checked with the keyboard only and with the accessibility tree in both languages
  - a visible focus ring on everything; errors are announced (`role="alert"`) and a refused phone number marks its field (`aria-invalid` + `aria-describedby`)
  - selected states are spoken, not only coloured (time buttons `aria-pressed`, dashboard tabs as real WAI-ARIA tabs with arrow keys / Home / End, following the reading direction)
  - every control has a name (status per row, working-hours "Sunday from/to" grouped per person), forms have `autocomplete`, faint grey text darkened to 4.5:1 contrast
  - a title per page in its language (the booking page includes the clinic's name); the language switch is tagged `lang="ar"` / `lang="en"`
  - week view: click (or Enter/Space) a visit to open its details in a modal `<dialog>` with a date and time field to move it — no dragging needed (2.5.7); 15-minute visits are 24px tall (2.5.8); after a move, focus goes back to the visit
  - visits in the grid say their day and time (the column isn't announced); the key instructions are a description, not repeated inside every name
  - toasts stay until closed (no time limit, 2.2.1), with a labelled close button outside the live region
- [x] **Breaks and time off**: a daily break per working day (saved as two working blocks), and one-off time off per doctor (whole days or a few hours, with a reason). Patients can't book those times and the dashboard can't move a visit into them; visits already booked inside new time off are listed so the clinic can move or cancel them. The week view shows time off as a striped area
- [ ] Paymob subscriptions (Free / Pro)
- [ ] Analytics (bookings, no-show rate, revenue)
- [x] **Hardening**: rate limiting, security headers, JSON logs, health and readiness checks, clean shutdown, browser tests in both languages with an accessibility check
- [x] **Deployment + CI**: checks on every pull request; tagged releases ship as Docker images with HTTPS, nightly backups and a tested restore (see [Deployment](#deployment))
- [ ] Swagger docs

## Tech stack

| Part | Tech |
|---|---|
| Backend | **NestJS 12** (TypeScript, ES modules) |
| Database | **PostgreSQL 17** + **Prisma 6** |
| Background jobs | **Redis** + **BullMQ** |
| Validation | **Zod** (one schema = runtime check + TypeScript type) |
| Frontend | **Next.js 16** (App Router) + **Tailwind CSS 4** |
| Dates | **Luxon** (backend), built-in `Intl` (frontend) |
| Tests | **Vitest** + **Supertest** against a real database |
| Local services | **Docker Compose** (Postgres, Redis, Mailpit for emails) |

## Architecture

A **modular monolith**: one NestJS app split into feature modules. Simpler to run and debug than
microservices at this size, and each module can be split out later if it ever needs to be.

```
 Browser ──▶ Next.js (localhost:3000)          /ar/... and /en/... pages
               │  /api/*  is forwarded to the API (same origin, so the login cookie just works)
               ▼
            NestJS API (localhost:3001)
               ├── auth/          signup, login, global guard (401 / 403)
               ├── services/      what the clinic offers
               ├── staff/         team + working hours
               ├── appointments/  slots, booking, status, reminder worker
               └── public/        booking page endpoints (no login)
               │                 │
               ▼                 ▼
          PostgreSQL          Redis ──▶ BullMQ worker ──▶ email (Mailpit in dev)
```

```
Mawid/
├── docker-compose.yml        Postgres, Redis, Mailpit
├── api/                      NestJS backend
│   ├── prisma/schema.prisma  the database tables
│   ├── prisma/migrations/    SQL history (incl. the no-overlap constraint)
│   ├── src/<feature>/        module + controller + service + schemas per feature
│   └── test/app.e2e-spec.ts  end-to-end tests
└── web/                      Next.js frontend
    └── src/
        ├── app/[lang]/       every page, under /ar or /en
        ├── dictionaries/     ar.json, en.json (all UI text)
        └── lib/              api client, date/money formatting
```

---

## Run it in VS Code

**You need:** Node.js 20+, Docker Desktop (running), VS Code.

1. Open the folder: **File → Open Folder… → `Desktop/Mawid`**. Accept the recommended extensions popup.
2. Open a terminal (**Terminal → New Terminal**) and start the database, Redis and the email inbox:
   ```bash
   docker compose up -d
   ```
3. **Backend** — in that terminal:
   ```bash
   cd api
   npx npm@12 install          # see "Notes" below for why npx npm@12
   npx prisma migrate dev      # creates the tables
   npm run start:dev           # API on http://localhost:3001
   ```
4. **Frontend** — open a second terminal (the **+** button in the terminal panel):
   ```bash
   cd web
   npm install
   npm run dev                 # app on http://localhost:3000
   ```
5. Open **http://localhost:3000** → create your clinic → add a service → open the **Staff** tab and set working hours → click **"Your booking page"** and book.

   **Or load demo data** (in `api/`): `npm run seed` creates three clinics, each with 3 doctors, a receptionist,
   4 services, 16 patients and 4 weeks of visits around today (past ones done / no-show, future ones booked / confirmed):

   | Clinic | City and week | Owner login | Booking page |
   |---|---|---|---|
   | Riyadh Smile Dental | Riyadh, Sun–Thu, morning and evening shifts | `owner@riyadh.mawid.demo` | `/ar/c/demo-riyadh` |
   | Al Waha Family Clinic | Dubai, Mon–Fri | `owner@dubai.mawid.demo` | `/ar/c/demo-dubai` |
   | Nile Dental Clinic | Cairo, Sat–Thu | `owner@cairo.mawid.demo` | `/ar/c/demo-cairo` |

   The password is `password123` (also `reception@…` and the doctors; `npm run seed` lists them all).
   Running it again resets the demo clinics only. With `DEMO_MODE=true` in `api/.env`, the login page also
   offers one-click demo logins, and the demo clinics reset every night at 03:00 (Riyadh).
6. Emails (reminders) land in Mailpit: **http://localhost:8025**

> `api/.env` holds local development settings. For a fresh copy: `cp api/.env.example api/.env`.

### Tests

```bash
cd api
npm test            # unit tests: slot calculation, timezones (no database needed)
npm run test:e2e    # whole API against the real database (docker compose must be up)
cd ../web
npm run test:e2e    # browser tests in Arabic and English, with an accessibility check
```

### Useful commands

| Command (in `api/`) | What it does |
|---|---|
| `npx prisma studio` | browse and edit the database in your browser |
| `npx prisma migrate dev --name <change>` | after editing `schema.prisma` |
| `npm run build` | compile the API |

| Command (in `web/`) | What it does |
|---|---|
| `npm run build` | production build (also type-checks) |
| `npm run lint` | ESLint |

---

## Design decisions

1. **Tenant isolation, enforced by the database client** — a Prisma Client extension adds the current clinic to every query on clinic data, from a per-request scope (`AsyncLocalStorage`) set by the auth guard or the public route. A query that forgets the filter still can't see another clinic, a query with no clinic set fails instead of running unfiltered, and the few cross-clinic operations (sign-in, the reminder worker) are marked with `acrossTenants()`. Tested against the real database, including with the extension switched off.
2. **Double-booking prevention** — checked twice: the app only accepts a currently free slot, and the database has
   `EXCLUDE USING gist ("staffId" WITH =, tstzrange("startsAt","endsAt") WITH &&)` so a race between two requests can't create an overlap.
3. **Timezones** — times are stored in UTC (`timestamptz`); slots are computed in the clinic's timezone with Luxon, so 09:00 in Cairo is 07:00 UTC in winter and 06:00 UTC in summer.
4. **Security** — scrypt password hashes, constant-time login check (an unknown email takes as long as a wrong password), httpOnly cookie, roles re-read from the database on every request, input validated with Zod at every endpoint.
5. **Background jobs** — reminders are delayed BullMQ jobs with the appointment id as job id, so cancelling an appointment removes its reminder; failed sends retry with backoff.
6. **i18n without a library** — the Next.js-documented `[lang]` + dictionaries pattern; TypeScript fails the build if `ar.json` misses a key.
7. **Live calendar with SSE, not WebSockets** — updates only flow server → browser, so Server-Sent Events are enough: built into NestJS (`@Sse`) and browsers (`EventSource`), no extra library, they pass through the same `/api` proxy so the login cookie just works, and the browser reconnects on its own. Events are filtered by clinic on the server, and a 20-second keep-alive stops proxies closing quiet connections. Each event carries the changed row (`{ type: "booked" | "updated", appointment }`) in the same shape as the list endpoint; the dashboard replaces that row by id, so a repeated event is harmless, and decides "which day" in the clinic's timezone. WebSockets would be the choice for two-way features such as chat.
8. **Drag and drop without a library** — plain pointer events with `setPointerCapture`; the drop column is found from the columns' real screen positions, so the same code works left-to-right and right-to-left. The API takes the new time as the clinic's wall clock (`{ date, time }`) rather than a UTC instant, so the browser never does timezone math, and `PATCH /appointments/:id` reuses the overlap constraint, so a drag can never double-book.
9. **Signed links instead of patient accounts** — patients never sign up. Each email carries an HMAC-signed link (`node:crypto`, constant-time compare), so there is no token table to keep, and the same free-slot and overlap rules protect a patient's reschedule as a new booking.

## Deployment

Production runs on one server with Docker Compose: Caddy (HTTPS), the web app, the API, PostgreSQL, Redis and a
nightly backup. Everything is in [`deploy/`](deploy/), and [`deploy/RUNBOOK.md`](deploy/RUNBOOK.md) covers setup,
releases, rollback, backups and restore. Releases are tags (`v1.2.0`) built and shipped by `.github/workflows/deploy.yml`.

## Working offline

Once installed, the project needs **no internet**:

- Docker images (Postgres, Redis, Mailpit) are stored locally after the first `docker compose up`.
- All packages, the Prisma engine and the **Cairo font** live in `node_modules` (the font comes from `@fontsource-variable/cairo`, not Google Fonts).
- Next.js docs for the exact installed version are in `web/node_modules/next/dist/docs/`.

Only these need internet: a fresh `npm install` (after deleting `node_modules`), adding new packages, and `git push`.
Skip `npx npm@12 install` when `api/node_modules` already exists — the packages are already there.

## Notes

- **npm**: npm 11.3.0 crashes on this dependency tree (`Cannot read properties of null (reading 'edgesOut')`, a bug in npm itself), so the API was installed with npm 12 through `npx npm@12`. Updating npm globally (`npm install -g npm@latest`) fixes it for good. npm 12 asks before running install scripts; the approved ones (Prisma's) are listed under `allowScripts` in `api/package.json`.
- **Ports**: Postgres runs on **5433**, because a local PostgreSQL service already uses 5432 on this PC.
- **127.0.0.1 vs localhost**: Prisma's engine couldn't reach `localhost:5433` on this machine, so `.env` uses `127.0.0.1`.
