# ADR-0002: Enforce the tenant filter in one Prisma extension, not by hand

**Status:** Accepted (implemented in `api/src/prisma/tenant-scope.ts`)
**Date:** 2026-12-28
**Deciders:** Project owner

## Context
Every clinic is a tenant, and every table except `Tenant` has a `tenantId`. Isolation today is a
convention: each service method adds `tenantId` to its `where` clause by hand. That's 71 mentions
across 9 files (`services`, `staff`, `appointments`, `public`, `auth`). Writes use
`updateMany({ id, tenantId })`, then `findUnique({ id })`.

It works: the cross-tenant e2e sweep in `api/test/app.e2e-spec.ts` passes, where clinic B gets a 404 on
every one of clinic A's ids and sees none of A's rows. But nothing stops the next query from forgetting
the filter. A slip leaks patient names and phone numbers between clinics, which is health data in Egypt
and the Gulf.

The danger grows with every new query: the insights module, waitlist and WhatsApp webhook are all coming.

Some code runs without a signed-in clinic and must still work:
- the public booking page, where the tenant comes from the slug;
- the patient manage link, where the tenant comes from the appointment;
- the BullMQ worker and the hourly reconcile job, which work across all tenants.

## Decision
Add a **Prisma client extension** that reads the current tenant from an `AsyncLocalStorage` request
context and adds `tenantId` to every query on tenant-scoped models. That covers `where` on
find/update/delete/count/aggregate and `data` on create.

- The auth guard and the public routes set the context: the signed-in user's tenant, or the tenant
  resolved from the slug or appointment.
- **No context means an error.** A tenant-scoped query with no tenant throws. It does not run unfiltered.
- Cross-tenant code (the worker, reconcile, migrations, seed) must ask for it explicitly, with
  `acrossTenants(...)`, so every bypass is greppable and reviewed.
- The cross-tenant e2e sweep stays as the proof.

Row-level security (Option C) is the next step, not this one. Revisit before a second developer joins
or before a hospital or large group with compliance demands signs on.

## Options Considered

### Option A: Keep filtering by hand
| Dimension | Assessment |
|---|---|
| Complexity | Low now; grows with every query |
| Cost | Free |
| Scalability | Poor: safety depends on every future query |
| Team familiarity | High |

**Pros:** nothing to build; easy to read.
**Cons:** one forgotten `where` is a data leak; reviews must check every query; tests only catch the
routes someone remembered to test.

### Option B: Prisma extension with request context (proposed)
| Dimension | Assessment |
|---|---|
| Complexity | Medium: one extension (~100 lines), context set in the guard and public routes |
| Cost | Free; negligible runtime cost |
| Scalability | Good: new queries are safe by default |
| Team familiarity | Medium: Prisma `$extends` and `AsyncLocalStorage` are new to the codebase |

**Pros:** safe by default; bypasses are explicit and few; the service code gets shorter.
**Cons:** raw SQL (`$queryRaw`) isn't covered, so insights queries must add the filter themselves and be
tested; the magic is less obvious to a new reader; a bug in the extension affects everything (so it gets
its own tests).

### Option C: Postgres row-level security
| Dimension | Assessment |
|---|---|
| Complexity | High: policies per table, `SET LOCAL app.tenant_id` per request inside a transaction |
| Cost | Free; some overhead from running every request in a transaction |
| Scalability | Strongest: the database refuses, whatever the app does, raw SQL included |
| Team familiarity | Low |

**Pros:** isolation even against app bugs and raw SQL; strong for audits.
**Cons:** the tenant setting must travel with the connection; Prisma pools connections, so every
request must wrap its queries in a transaction that sets it; migrations and the worker need a separate
role that bypasses RLS; harder to debug.

## Trade-off Analysis
A is cheapest today and the riskiest tomorrow. C is the strongest guarantee, but it fights Prisma's
connection pooling and slows down a solo developer before the pilot. B removes the most likely failure,
a forgotten `where` in a new query, for about a day of work. It keeps raw SQL as the one known gap, which
only the insights module will use. B also prepares C: the request context it adds is exactly what RLS
would need for `SET LOCAL`.

## Consequences
- Easier: writing new modules (insights, waitlist, webhooks) without leaking data; reviewing, because
  bypasses are searchable.
- Harder: background jobs and scripts must use `$allTenants` on purpose.
- Revisit: move to RLS (Option C) before a second developer joins, before a compliance review, or if raw
  SQL grows beyond the insights module.

## Action Items
1. [x] Request scope on `AsyncLocalStorage`, set in `AuthGuard` and in the public and manage routes.
2. [x] Prisma extension: adds `tenantId` to every query on clinic models; throws with no clinic set;
   a query naming another clinic throws instead of being rewritten; `acrossTenants()` for the exceptions.
3. [x] Unit tests for every operation, and an e2e test against the real database: a query that forgets
   the filter can't read, update or delete another clinic's rows (it fails with the extension off).
4. [x] The hand-written `tenantId` filters stay as a second layer; the extension checks they match.
5. [ ] Review checklist item: every `$queryRaw` includes `"tenantId" = ...` (none touch clinic data today).
