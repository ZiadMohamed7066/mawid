"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, NEXT_STATUS, type Appointment, type AppointmentChange, type Me, type Status } from "@/lib/api";
import { addDays, dateIn, formatDateTime, formatTime, hijriDate, todayIn, weekStart } from "@/lib/format";
import { WeekView } from "./WeekView";
import { WhatsAppLink } from "./WhatsAppLink";

// ISO times from the API all have the same format, so comparing the text sorts them by time.
const byTime = (a: Appointment, b: Appointment) => a.startsAt.localeCompare(b.startsAt);

const FIRST_DAY_KEY = "mawid-week-starts-on";
/** The saved first day of the week (6 = Saturday if none was chosen, or storage is blocked). */
function readFirstDay() {
  try {
    const saved = Number(localStorage.getItem(FIRST_DAY_KEY) ?? 6);
    return [6, 0, 1].includes(saved) ? saved : 6;
  } catch {
    return 6;
  }
}

// Toast title (a dashboard dictionary key) for each thing a patient can do.
const TOAST = { booked: "newBooking", cancelled: "patientCancelled", moved: "patientMoved" } as const;

type Range = { first: string; last: string }; // the days on screen, "2026-12-05".."2026-12-11"

/** Put a changed appointment into the list: replaced if it is still on screen, dropped if it moved away. */
function upsert(list: Appointment[] | null, appointment: Appointment, range: Range, timezone: string) {
  if (!list) return list; // still loading: the fetch will include it
  const day = dateIn(appointment.startsAt, timezone); // "which day" is decided in the clinic's timezone
  const others = list.filter((a) => a.id !== appointment.id); // replacing (not adding) makes repeats harmless
  return day >= range.first && day <= range.last ? [...others, appointment].sort(byTime) : others;
}

export function AppointmentsTab({ me, lang, t }: { me: Me; lang: string; t: Dict }) {
  const timezone = me.tenant.timezone;
  const router = useRouter();
  const [date, setDate] = useState(() => todayIn(timezone));
  const [view, setView] = useState<"day" | "week">("day");
  const days = view === "week" ? 7 : 1;
  // Saturday, Sunday or Monday: a choice for this browser (a reading preference, so not stored for the whole clinic).
  const [firstDay, setFirstDay] = useState(() => readFirstDay());
  const first = view === "week" ? weekStart(date, firstDay) : date;
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the day again
  const [live, setLive] = useState(false);
  // What patients just did (new booking, or a change from their email link): highlighted row + toast
  const [latest, setLatest] = useState<{ appointment: Appointment; kind: keyof typeof TOAST } | null>(null);
  const shown = useRef<Range>({ first, last: first }); // the live listener reads it without reconnecting
  const d = t.dashboard;

  // Which days `items` belongs to: until the new days arrive, show "loading" instead of old rows in a new layout.
  const [loadedFor, setLoadedFor] = useState("");
  const range = `${first}+${days}`;
  useEffect(() => {
    let current = true; // ignore an answer for days we have already left
    shown.current = { first, last: addDays(first, days - 1) };
    api<Appointment[]>(`/appointments?date=${first}&days=${days}`)
      .then((list) => {
        if (!current) return;
        setItems(list);
        setLoadedFor(`${first}+${days}`);
      })
      .catch((err) => current && setError(errorText(err, t)));
    return () => {
      current = false;
    };
  }, [first, days, reload, t]);
  const ready = loadedFor === range;

  // Live calendar: the server sends each changed appointment, and we update just that row.
  // EventSource reconnects by itself if the connection drops, but gives up for good after an error
  // response (e.g. a 500 while the API restarts). Then we open a new one after a few seconds.
  useEffect(() => {
    let events: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    let dropped = false;
    let stopped = false; // the tab was closed: a late login check must not open a new stream
    const connect = () => {
      if (stopped) return;
      events = new EventSource("/api/appointments/events");
      events.onopen = () => {
        setLive(true);
        if (dropped) setReload((n) => n + 1); // changes may have happened while we were disconnected
      };
      events.onerror = () => {
        setLive(false);
        dropped = true;
        if (events.readyState === EventSource.CLOSED) retry = setTimeout(reconnect, 5000);
      };
      events.onmessage = (event) => {
        const { type, appointment, byPatient } = JSON.parse(event.data) as AppointmentChange;
        setItems((list) => upsert(list, appointment, shown.current, timezone));
        // Only patients book, and byPatient marks their own changes: never something you just did yourself.
        if (type === "booked") setLatest({ appointment, kind: "booked" });
        else if (byPatient) setLatest({ appointment, kind: appointment.status === "CANCELLED" ? "cancelled" : "moved" });
      };
    };
    // Before trying again: if the login has expired (401), go to the login page instead of retrying forever.
    // Any other failure (API still restarting) just waits a bit longer.
    const reconnect = () =>
      api("/auth/me")
        .then(connect)
        .catch((err) => {
          if (stopped) return;
          if (err instanceof ApiError && err.status === 401) router.replace(`/${lang}/login`);
          else retry = setTimeout(reconnect, 5000);
        });
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      events.close();
    };
  }, [timezone, lang, router]);

  async function changeStatus(id: string, status: Status) {
    try {
      await api(`/appointments/${id}/status`, { method: "PATCH", body: { status } });
      setItems((list) => list?.map((a) => (a.id === id ? { ...a, status } : a)) ?? null);
    } catch (err) {
      setError(errorText(err, t));
    }
  }

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-end gap-2">
          <div className="max-w-xs flex-1">
            <label className="block">
              <span className="label">{d.date}</span>
              <input
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-describedby={hijriDate(date, timezone, lang) ? "date-hijri" : undefined}
              />
            </label>
            {/* The same day in the Hijri calendar, for Gulf clinics. */}
            {hijriDate(date, timezone, lang) && (
              <p id="date-hijri" className="mt-1 text-sm text-slate-600">
                {hijriDate(date, timezone, lang)}
              </p>
            )}
          </div>
          {/* Chevrons point the reading direction: flipped in Arabic. One group, so a narrow screen never splits them. */}
          <div className="flex gap-2">
            <button className="btn-light" aria-label={d.previous} onClick={() => setDate(addDays(date, -days))}>
              <span className="inline-block rtl:rotate-180">‹</span>
            </button>
            <button className="btn-light" aria-label={d.next} onClick={() => setDate(addDays(date, days))}>
              <span className="inline-block rtl:rotate-180">›</span>
            </button>
          </div>
          <div className="flex overflow-hidden rounded-lg border border-slate-300">
            {(["day", "week"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`px-3 py-2 ${view === v ? "bg-teal-700 text-white" : "bg-white hover:bg-slate-100"}`}
              >
                {v === "day" ? d.dayView : d.weekView}
              </button>
            ))}
          </div>
          {view === "week" && (
            <label className="block">
              <span className="label">{d.weekStartsOn}</span>
              <select
                className="input"
                value={firstDay}
                onChange={(e) => {
                  const day = Number(e.target.value);
                  setFirstDay(day);
                  try {
                    localStorage.setItem(FIRST_DAY_KEY, String(day));
                  } catch {
                    // storage blocked: the choice lasts until the page is closed
                  }
                }}
              >
                {[6, 0, 1].map((day) => (
                  <option key={day} value={day}>
                    {t.weekdays[day]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <span className={`flex items-center gap-2 text-sm ${live ? "text-teal-700" : "text-slate-600"}`}>
          <span className={`h-2 w-2 rounded-full ${live ? "bg-teal-600" : "bg-slate-300"}`} />
          {live ? d.live : d.offline}
        </span>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {!ready && <p>{d.loading}</p>}
      {ready && view === "week" && items && (
        <WeekView
          items={items}
          meId={me.id}
          start={first}
          timezone={timezone}
          clinicName={me.tenant.name}
          lang={lang}
          t={t}
          onMoved={(appointment) => setItems((list) => upsert(list, appointment, shown.current, timezone))}
        />
      )}
      {ready && view === "day" && items?.length === 0 && <p className="text-slate-500">{d.noAppointments}</p>}

      {ready && view === "day" && !!items?.length && (
        <div className="overflow-x-auto overflow-y-hidden">
          <table className="w-full text-start">
            <thead className="text-sm text-slate-500">
              <tr>
                <th className="py-2 text-start">{d.time}</th>
                <th className="text-start">{d.patient}</th>
                <th className="text-start">{d.service}</th>
                <th className="text-start">{d.staffMember}</th>
                <th className="text-start">{d.status}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr
                  key={a.id}
                  className={`border-t border-slate-100 transition-colors duration-1000 ${latest?.appointment.id === a.id ? "bg-teal-50" : ""}`}
                >
                  <td className="py-3 pe-2 font-semibold whitespace-nowrap">{formatTime(a.startsAt, timezone, lang)}</td>
                  <td>
                    {a.patient.name}
                    {/* <bdi dir="ltr"> keeps "+20..." in order without changing the cell's RTL alignment */}
                    <span className="block text-sm text-slate-500">
                      <bdi dir="ltr">{a.patient.phone}</bdi>
                    </span>
                    <WhatsAppLink appointment={a} clinicName={me.tenant.name} timezone={timezone} lang={lang} t={t} />
                  </td>
                  <td>{lang === "ar" ? a.service.nameAr : a.service.nameEn}</td>
                  <td>{a.staff.name}</td>
                  <td>
                    <select
                      className="input py-1"
                      aria-label={`${d.status}: ${a.patient.name}${lang === "ar" ? "، " : ", "}${formatTime(a.startsAt, timezone, lang)}`}
                      value={a.status}
                      onChange={(e) => changeStatus(a.id, e.target.value as Status)}
                    >
                      {/* only the statuses this visit can take next (the API refuses the others with 409) */}
                      {(Object.keys(t.statuses) as Status[])
                        .filter((s) => s === a.status || NEXT_STATUS[a.status].includes(s))
                        .map((s) => (
                        <option key={s} value={s}>
                          {t.statuses[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Toast for what a patient just did. It stays until you close it or a newer one replaces it, so nobody has
          to read it within a time limit (WCAG 2.2.1). Only the message is in the live region, so screen readers
          announce it once, without the close button. end-4 = bottom-right in English, bottom-left in Arabic. */}
      <div className="fixed inset-x-4 bottom-4 sm:start-auto sm:end-4 sm:w-96">
        <div
          className={latest ? "flex items-start gap-3 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg" : ""}
        >
          <p aria-live="polite" className="flex-1">
            {latest && (
              <>
                <strong>{d[TOAST[latest.kind]]}:</strong> <bdi>{latest.appointment.patient.name}</bdi> ·{" "}
                {formatDateTime(latest.appointment.startsAt, timezone, lang)}
              </>
            )}
          </p>
          {latest && (
            <button
              onClick={() => setLatest(null)}
              aria-label={d.close}
              className="-my-1 rounded px-2 text-lg leading-none hover:bg-slate-700"
            >
              ×
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
