# ADR-0001: Patient messages go through one `Notifier`, free channels first

**Status:** Accepted
**Date:** 2026-12-28
**Deciders:** Project owner

## Context
Patients get three messages per visit: "booked", "moved" and a reminder 24h before. Each carries the
link to cancel or change the visit. Today `ReminderProcessor` (`api/src/appointments/reminder.processor.ts`)
sends them by SMTP only. It sends both Arabic and English in one email, because the patient's language
isn't stored.

Three facts make email-only wrong for this market:
- `Patient.email` is optional and `phone` is required. Most patients in Egypt and the Gulf book with a
  phone only, so they get no reminder at all. Fewer no-shows is the main thing clinics pay for.
- WhatsApp is how clinics and patients talk there.
- The owner asked for the free option. Meta's WhatsApp Cloud API charges per message, and providers
  report that from 1 Oct 2026 even in-window utility messages are paid. Meta's own page doesn't
  clearly confirm this yet, so check the live rate card before pricing Pro.

## Decision
Add `api/src/notify/`, a `Notifier` that takes one message (kind, appointment, language) and hands it
to every channel the patient can be reached on. Channels, in order of rollout:

1. **Email.** Through a transactional provider's free tier (e.g. Brevo, about 300 a day), from a real
   domain with SPF, DKIM and DMARC. One language, taken from a new `Patient.lang`.
2. **Web push.** The `web-push` library with VAPID keys. After booking, the page offers "Remind me on
   this device". It's free, instant, and needs no email. The subscription is stored per appointment.
3. **One-tap WhatsApp.** A dashboard button that opens `wa.me/<E.164>?text=<prefilled message + manage
   link>`. Staff tap Send in their own WhatsApp. It costs nothing, but it isn't automatic.
4. **WhatsApp Cloud API** (later, Pro). A channel behind a feature flag, paid per message, billed into
   the Pro plan.

`ReminderProcessor` stops calling nodemailer: it builds the message and calls `Notifier`. A channel
that fails throws, so BullMQ retries the job. Retries must not resend on channels that already
succeeded, so each send is recorded by (job id, channel).

## Options Considered

### Option A: Notifier with free channels first, WhatsApp API later (chosen)
| Dimension | Assessment |
|---|---|
| Complexity | Medium: one interface, three small channels, one table for push subscriptions |
| Cost | ~0 until the Pro WhatsApp channel is turned on |
| Scalability | Good: channels are independent and added without touching booking code |
| Team familiarity | High: SMTP and BullMQ already in use; web push is a small library |

**Pros:** reaches phone-only patients today for free; WhatsApp automation becomes a Pro feature with a
clear cost to price against; the booking code never changes when a channel is added.
**Cons:** web push needs the patient to accept a browser prompt, and iOS needs the site added to the
home screen; one-tap WhatsApp needs a staff member to press Send.

### Option B: WhatsApp Cloud API from day one
| Dimension | Assessment |
|---|---|
| Complexity | Medium-high: Meta business verification, template approval, webhooks |
| Cost | Paid per message from the first pilot clinic |
| Scalability | Good |
| Team familiarity | Low |

**Pros:** the best reach and the best experience: automatic, and the patient can reply.
**Cons:** not free; weeks of Meta verification before the pilot; costs before anyone pays.

### Option C: SMS gateway
| Dimension | Assessment |
|---|---|
| Complexity | Low |
| Cost | Paid per message (local gateways) |
| Scalability | Good |
| Team familiarity | Medium |

**Pros:** reaches every phone and needs no approval.
**Cons:** not free; no replies or buttons; Arabic SMS splits into more billable parts.

## Trade-off Analysis
The real trade is **reach versus cost**. Option B reaches the most patients but breaks the "free"
constraint and delays the pilot. Option A gives up full automation for phone-only patients: push needs
consent, and one-tap needs a staff click. In return it costs nothing and ships in days. Because every
channel sits behind the same `Notifier`, choosing A doesn't block B: B becomes one more channel turned
on per clinic when the clinic pays.

## Consequences
- Easier: adding SMS or WhatsApp later; one place to log what was sent where; sending in the patient's
  language.
- Harder: a retried job must skip channels that already succeeded (needs a small send log).
- Revisit: after the pilot, compare the no-show rate with and without push and one-tap. If one-tap
  clicks are rare, Pro WhatsApp is the upgrade to sell.

## Action Items
1. [ ] `Patient.lang` migration; the booking page sends the page language.
2. [ ] `Notifier` interface, `EmailChannel` (MAIL_FROM from env), send log per (job, channel).
3. [ ] `PushChannel`, VAPID keys, `PushSubscription` table, `web/public/sw.js`, opt-in after booking.
4. [ ] One-tap WhatsApp button in the day list and the week-view dialog; phones stored as E.164 (`libphonenumber-js`).
5. [ ] `WhatsAppCloudChannel` stub behind a flag, off by default.
