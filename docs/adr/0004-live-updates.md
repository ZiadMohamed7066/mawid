# ADR-0004: Live dashboard: in-process SSE now, Redis pub/sub at the second instance

**Status:** Accepted
**Date:** 2026-12-28
**Deciders:** Project owner

## Context
Dashboards update live when a patient books, cancels or moves a visit. `AppointmentsService.changes`
is an RxJS `Subject` in the API process's memory. `GET /appointments/events` streams it as Server-Sent
Events, filtered to the signed-in clinic.

That only reaches dashboards connected to the same process. With two API instances, or with events
published from a separate worker process, a dashboard on instance 1 never hears a booking made on
instance 2. Nothing errors; the dashboard just goes quietly out of date.

ADR-0003 runs one API process for the pilot. The BullMQ worker runs inside that process today and
publishes no live events.

## Decision
**Keep the in-process `Subject` while one API process runs.** Make the switch cheap and the trigger
explicit:

- Hide the `Subject` behind a small `ChangeBus` interface: `publish(change)` and `stream(tenantId)`.
  Today's implementation is the in-memory one.
- **Trigger:** before running a second API instance, or before moving the worker into its own process
  *and* letting it publish events, switch to `RedisChangeBus`. It publishes to one Redis channel per
  tenant (`changes:<tenantId>`) and subscribes per open stream. Redis is already in the stack.
- Each SSE message stays the full changed row, so a dashboard never needs a second request.
  Dashboards already re-fetch after a reconnect, which covers events missed while the connection was down.

## Options Considered

### Option A: In-process `Subject` behind an interface; switch at the trigger (chosen)
| Dimension | Assessment |
|---|---|
| Complexity | Low now; the switch is one class later |
| Cost | Free |
| Scalability | One instance; the swap gives N instances |
| Team familiarity | High: it's the current code |

**Pros:** nothing new to run or debug during the pilot; the upgrade path is written down.
**Cons:** someone has to honour the trigger. If a second instance is started without the swap, live
updates silently break (the deploy runbook must say so).

### Option B: Redis pub/sub now
| Dimension | Assessment |
|---|---|
| Complexity | Medium: a subscriber connection per process, cleanup per stream, failure handling |
| Cost | Free (Redis already runs) |
| Scalability | N instances |
| Team familiarity | Medium |

**Pros:** ready for scale; the worker could publish events.
**Cons:** more moving parts before they're needed; if Redis is down, live updates stop even on a
single box.

### Option C: Postgres `LISTEN/NOTIFY`
| Dimension | Assessment |
|---|---|
| Complexity | Medium: a dedicated connection outside Prisma's pool; 8 KB payload limit |
| Cost | Free |
| Scalability | N instances |
| Team familiarity | Low |

**Pros:** events can fire from the database itself (triggers), so nothing is missed by app code.
**Cons:** needs a raw `pg` connection next to Prisma; payload limit; it ties live updates to database
load.

## Trade-off Analysis
A trades guaranteed scale for zero extra parts during a pilot that runs one process by design
(ADR-0003). The risk isn't technical, it's forgetting the trigger, so the trigger is in this record, in
the code comment, and in the runbook. B is the right end state and costs about a day when needed. C only
wins if events must come from outside the app, which isn't the case.

## Consequences
- Easier: the pilot runs with one less moving part.
- Harder: scaling out is a deliberate step, not a config change.
- Revisit: at the trigger above, or if the waitlist or WhatsApp work ever has the worker change
  appointments (then it must publish through `ChangeBus`, and Redis becomes required).

## Action Items
1. [ ] Extract `ChangeBus` (in-memory) from `AppointmentsService.changes`; no behaviour change, SSE e2e tests stay green.
2. [ ] Add "second instance ⇒ switch to `RedisChangeBus` first" to `deploy/RUNBOOK.md`.
3. [ ] When triggered: `RedisChangeBus` with a channel per tenant; an e2e test with two app instances sharing Redis.
