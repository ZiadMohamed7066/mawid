"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, type Service } from "@/lib/api";
import { formatDateTime, formatPrice, formatTime, hijriDate, todayIn } from "@/lib/format";
import { Field } from "../../Field";

type Clinic = { name: string; timezone: string; services: Service[]; staff: { id: string; name: string }[] };

// Everything the patient chose or typed. Switching language loads the page again (/ar/... -> /en/...),
// so the form keeps a draft in sessionStorage and fills itself back in. The draft disappears when the tab is closed.
type Draft = {
  serviceId: string;
  staffId: string;
  date: string;
  slot: string;
  name: string;
  phone: string;
  email: string;
  bookedAt: string;
};

function readDraft(key: string): Partial<Draft> {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "{}");
  } catch {
    return {}; // storage blocked (private mode) or broken: start empty
  }
}

export function BookingForm({ slug, lang, t }: { slug: string; lang: string; t: Dict }) {
  const draftKey = `mawid-booking-${slug}`;
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [missing, setMissing] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slot, setSlot] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the slots again
  const [clinicVersion, setClinicVersion] = useState(0); // bump to fetch the clinic again
  const [choiceGone, setChoiceGone] = useState(false); // the saved service/doctor was removed by the clinic
  const [error, setError] = useState("");
  const [badDetails, setBadDetails] = useState(false); // the API refused the name/phone (400): mark those fields
  const [bookedAt, setBookedAt] = useState("");
  const b = t.booking;
  // The chosen time is no longer in the free list: someone else booked it first.
  const slotTaken = !!slot && slots !== null && !slots.includes(slot);

  // 1. Load the clinic, then restore the draft (or preselect the first service, staff member and today).
  useEffect(() => {
    let current = true; // an older load that finishes late must not overwrite this one
    api<Clinic>(`/public/${slug}`)
      .then((c) => {
        if (!current) return;
        const draft = readDraft(draftKey);
        const today = todayIn(c.timezone);
        // Only reuse choices that still exist (the clinic may have removed a service since).
        const keep = c.services.some((s) => s.id === draft.serviceId) && c.staff.some((s) => s.id === draft.staffId);
        setChoiceGone(!!draft.serviceId && !keep); // there was a choice, and it no longer exists: tell the patient
        setClinic(c);
        setServiceId(keep ? draft.serviceId! : (c.services[0]?.id ?? ""));
        setStaffId(keep ? draft.staffId! : (c.staff[0]?.id ?? ""));
        setDate(keep && draft.date && draft.date >= today ? draft.date : today);
        setSlot(keep ? (draft.slot ?? "") : "");
        setName(draft.name ?? "");
        setPhone(draft.phone ?? "");
        setEmail(draft.email ?? "");
        setBookedAt(draft.bookedAt ?? "");
      })
      .catch(() => current && setMissing(true));
    return () => {
      current = false;
    };
  }, [slug, draftKey, clinicVersion]);

  // 2. Save the draft on every change (only after it was restored, so an empty form never overwrites it).
  useEffect(() => {
    if (!clinic) return;
    const draft: Draft = { serviceId, staffId, date, slot, name, phone, email, bookedAt };
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // storage blocked: the form still works, it just won't survive a language switch
    }
  }, [clinic, draftKey, serviceId, staffId, date, slot, name, phone, email, bookedAt]);

  // 3. Whenever the choices change, load the free times.
  useEffect(() => {
    if (!serviceId || !staffId || !date) return;
    let current = true; // ignore the answer for a day/service the patient has already left
    const query = new URLSearchParams({ serviceId, staffId, date });
    api<string[]>(`/public/${slug}/slots?${query}`)
      .then((list) => current && setSlots(list)) // a chosen time missing from this list shows "time taken" (slotTaken)
      .catch((err) => current && setError(errorText(err, t)));
    return () => {
      current = false;
    };
  }, [slug, serviceId, staffId, date, reload, t]);

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const appointment = await api<{ startsAt: string }>(`/public/${slug}/book`, {
        method: "POST",
        body: {
          serviceId,
          staffId,
          startsAt: slot,
          patient: { name, phone, ...(email.trim() && { email: email.trim() }) },
        },
      });
      setError("");
      setBadDetails(false);
      setSlot("");
      setBookedAt(appointment.startsAt);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 409) {
        setReload((n) => n + 1); // someone else took the time: the fresh list no longer has it, so slotTaken shows
      } else if (status === 404) {
        setClinicVersion((n) => n + 1); // the service or doctor was just removed: reload the clinic, choiceGone shows
      } else {
        setError(errorText(err, t, { 400: b.invalid }));
        setBadDetails(status === 400);
        setReload((n) => n + 1);
      }
    }
  }

  // Changing what you book clears the chosen time (it belonged to the old choice).
  const choose = (set: (value: string) => void) => (value: string) => {
    set(value);
    setSlot("");
  };

  if (missing) return <p className="error" role="alert">{b.notFound}</p>;
  if (!clinic) return <p>{t.dashboard.loading}</p>;

  // Nothing to book: no services, or no doctor with working hours.
  if (!clinic.services.length || !clinic.staff.length) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h1 className="text-2xl font-bold">{clinic.name}</h1>
        <p className="notice" role="status">
          {b.closed}
        </p>
      </div>
    );
  }

  if (bookedAt) {
    return (
      <div className="card mx-auto max-w-lg space-y-4 text-center">
        <p className="text-xl font-bold text-teal-700">
          {b.success} {formatDateTime(bookedAt, clinic.timezone, lang)}
        </p>
        <button
          className="btn-light"
          onClick={() => {
            setBookedAt("");
            setReload((n) => n + 1);
          }}
        >
          {b.bookAnother}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">
        {b.title} · {clinic.name}
      </h1>

      {choiceGone && (
        <p className="notice" role="status">
          {b.choiceGone}
        </p>
      )}

      <div className="card space-y-4">
        <label className="block">
          <span className="label">{b.chooseService}</span>
          <select className="input" value={serviceId} onChange={(e) => choose(setServiceId)(e.target.value)}>
            {clinic.services.map((s) => (
              <option key={s.id} value={s.id}>
                {lang === "ar" ? s.nameAr : s.nameEn} · {s.durationMin} {b.minutes} ·{" "}
                {formatPrice(s.price, clinic.timezone, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="label">{b.chooseStaff}</span>
          <select className="input" value={staffId} onChange={(e) => choose(setStaffId)(e.target.value)}>
            {clinic.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <div>
          <label className="block">
            <span className="label">{b.chooseDate}</span>
            <input
              type="date"
              className="input"
              value={date}
              min={todayIn(clinic.timezone)}
              onChange={(e) => choose(setDate)(e.target.value)}
              aria-describedby={date && hijriDate(date, clinic.timezone, lang) ? "date-hijri" : undefined}
            />
          </label>
          {/* The same day in the Hijri calendar, for Gulf clinics. */}
          {date && hijriDate(date, clinic.timezone, lang) && (
            <p id="date-hijri" className="mt-1 text-sm text-slate-600">
              {hijriDate(date, clinic.timezone, lang)}
            </p>
          )}
        </div>

        <div>
          <span id="times-label" className="label">
            {b.chooseTime}
          </span>
          {slotTaken && (
            <p className="notice mb-2" role="status">
              {b.slotTaken}
            </p>
          )}
          {slots?.length === 0 && <p className="text-slate-500">{b.noSlots}</p>}
          {/* A named group, so each time button is read as part of "Pick a time" */}
          <div role="group" aria-labelledby="times-label" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {slots?.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSlot(s);
                  setChoiceGone(false); // the patient has chosen again
                }}
                aria-pressed={s === slot} // "selected" is said out loud, not only shown in colour
                className={s === slot ? "btn" : "btn-light"}
              >
                {formatTime(s, clinic.timezone, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {slot && !slotTaken && (
        <form onSubmit={book} className="card space-y-4">
          {/* After a refused submit, screen readers hear "invalid" on these fields, plus the message below. */}
          <Field
            label={b.yourName}
            name="name"
            autoComplete="name"
            minLength={2}
            value={name}
            aria-invalid={badDetails}
            aria-describedby={badDetails ? "booking-error" : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            label={b.phone}
            name="phone"
            type="tel"
            autoComplete="tel"
            dir="ltr"
            value={phone}
            aria-invalid={badDetails}
            aria-describedby={badDetails ? "booking-error" : undefined}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Field
            label={b.emailOptional}
            name="email"
            type="email"
            autoComplete="email"
            dir="ltr"
            required={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn w-full">{b.confirm}</button>
        </form>
      )}

      {error && (
        <p id="booking-error" className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
