"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, type PatientAppointment } from "@/lib/api";
import { formatDateTime, formatTime, hijriInstant, todayIn } from "@/lib/format";

type Step = "view" | "reschedule" | "confirmCancel";

export function ManageBooking({ id, token, lang, t }: { id: string; token: string; lang: string; t: Dict }) {
  const m = t.manage;
  const base = `/manage/${id}/${token}`;
  const [appointment, setAppointment] = useState<PatientAppointment | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [step, setStep] = useState<Step>("view");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slot, setSlot] = useState("");
  const [done, setDone] = useState(""); // the success message after cancelling or moving
  const [notice, setNotice] = useState(""); // something changed meanwhile (time taken, too late)
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PatientAppointment>(base)
      .then(setAppointment)
      .catch(() => setInvalid(true)); // wrong/old link and missing appointment look the same on purpose
  }, [base]);

  // Free times for the new day (same service and doctor). The visit's own time shows as busy, so it can't be "moved" onto itself.
  useEffect(() => {
    if (step !== "reschedule" || !appointment || !date) return;
    let current = true;
    const query = new URLSearchParams({ serviceId: appointment.service.id, staffId: appointment.staff.id, date });
    api<string[]>(`/public/${appointment.tenant.slug}/slots?${query}`)
      .then((list) => current && setSlots(list))
      .catch((err) => current && setError(errorText(err, t)));
    return () => {
      current = false;
    };
  }, [step, appointment, date, notice, t]); // a new notice (time taken) loads the times again

  // 409 = the visit changed meanwhile (time taken, or it can no longer be changed): reload and explain.
  async function act(path: "cancel" | "reschedule", body?: { startsAt: string }) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api<PatientAppointment>(`${base}/${path}`, { method: "POST", body });
      setAppointment(updated);
      setDone(path === "cancel" ? m.cancelled : `${m.moved} ${formatDateTime(updated.startsAt, updated.tenant.timezone, lang)}`);
      setStep("view");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const fresh = await api<PatientAppointment>(base).catch(() => null);
        if (fresh) setAppointment(fresh);
        const stillOpen = fresh && changeable(fresh);
        setNotice(stillOpen && path === "reschedule" ? t.booking.slotTaken : m.locked);
        setSlot("");
        if (!stillOpen) setStep("view");
      } else setError(errorText(err, t));
    }
    setBusy(false);
  }

  if (invalid) return <p className="notice mx-auto max-w-lg">{m.invalid}</p>;
  if (!appointment) return <p>{t.dashboard.loading}</p>;

  const tz = appointment.tenant.timezone;
  const serviceName = lang === "ar" ? appointment.service.nameAr : appointment.service.nameEn;
  const open = changeable(appointment);

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">
        {m.title} · {appointment.tenant.name}
      </h1>

      {done && (
        <p className="rounded-lg bg-teal-50 px-3 py-2 text-teal-800" role="status">
          {done}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <dl className="card grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-slate-500">{m.service}</dt>
        <dd>{serviceName}</dd>
        <dt className="text-slate-500">{m.doctor}</dt>
        <dd>{appointment.staff.name}</dd>
        <dt className="text-slate-500">{m.when}</dt>
        <dd>
          <span className="font-semibold">{formatDateTime(appointment.startsAt, tz, lang)}</span>
          {hijriInstant(appointment.startsAt, tz, lang) && (
            <span className="block text-sm text-slate-600">{hijriInstant(appointment.startsAt, tz, lang)}</span>
          )}
        </dd>
        <dt className="text-slate-500">{m.status}</dt>
        <dd>{t.statuses[appointment.status]}</dd>
      </dl>

      {/* Cancelled, done or already started: explain (unless a notice just did) and offer a new booking. */}
      {!open && (
        <div className="space-y-3">
          {appointment.status !== "CANCELLED" && !notice && <p className="notice">{m.locked}</p>}
          <Link href={`/${lang}/c/${appointment.tenant.slug}`} className="btn-light inline-block">
            {m.bookNew}
          </Link>
        </div>
      )}

      {open && step === "view" && (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn"
            onClick={() => {
              setStep("reschedule");
              setDate(todayIn(tz));
              setSlot("");
              setDone("");
            }}
          >
            {m.changeTime}
          </button>
          <button className="btn-light text-red-700" onClick={() => setStep("confirmCancel")}>
            {m.cancel}
          </button>
        </div>
      )}

      {/* Asked on the page, not with window.confirm(), so it is translated and works everywhere. */}
      {open && step === "confirmCancel" && (
        <div className="card space-y-3">
          <p>{m.cancelSure}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn bg-red-700 hover:bg-red-800" disabled={busy} onClick={() => act("cancel")}>
              {m.yesCancel}
            </button>
            <button className="btn-light" onClick={() => setStep("view")}>
              {m.keep}
            </button>
          </div>
        </div>
      )}

      {open && step === "reschedule" && (
        <div className="card space-y-4">
          <label className="block">
            <span className="label">{t.booking.chooseDate}</span>
            <input
              type="date"
              className="input"
              value={date}
              min={todayIn(tz)}
              onChange={(e) => {
                setDate(e.target.value);
                setSlot("");
              }}
            />
          </label>
          <div>
            <span id="times-label" className="label">
              {m.pickTime}
            </span>
            {slots?.length === 0 && <p className="text-slate-500">{t.booking.noSlots}</p>}
            <div role="group" aria-labelledby="times-label" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {slots?.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSlot(s)}
                  aria-pressed={s === slot}
                  className={s === slot ? "btn" : "btn-light"}
                >
                  {formatTime(s, tz, lang)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {slot && (
              <button className="btn" disabled={busy} onClick={() => act("reschedule", { startsAt: slot })}>
                {m.moveTo} {formatDateTime(slot, tz, lang)}
              </button>
            )}
            <button className="btn-light" onClick={() => setStep("view")}>
              {m.back}
            </button>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Same rule as the API: booked or confirmed, and not started yet. */
const changeable = (a: PatientAppointment) =>
  (a.status === "BOOKED" || a.status === "CONFIRMED") && a.startsAt > new Date().toISOString();
