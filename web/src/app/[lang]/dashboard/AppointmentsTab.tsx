"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, type Appointment, type AppointmentChange, type Me, type Status } from "@/lib/api";
import { addDays, dateIn, formatDateTime, formatTime, todayIn, weekStart } from "@/lib/format";
import { WeekView } from "./WeekView";

// ISO times from the API all have the same format, so comparing the text sorts them by time.
const byTime = (a: Appointment, b: Appointment) => a.startsAt.localeCompare(b.startsAt);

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
  const first = view === "week" ? weekStart(date) : date;
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the day again
  const [live, setLive] = useState(false);
  const [latest, setLatest] = useState<Appointment | null>(null); // newest booking: highlighted row + toast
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
      .catch((err) => current && setError(errorText(err)));
    return () => {
      current = false;
    };
  }, [first, days, reload]);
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
        const { type, appointment } = JSON.parse(event.data) as AppointmentChange;
        setItems((list) => upsert(list, appointment, shown.current, timezone));
        if (type === "booked") setLatest(appointment); // only patients book, so this is never your own action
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

  // The highlight and toast disappear after a few seconds.
  useEffect(() => {
    if (!latest) return;
    const timer = setTimeout(() => setLatest(null), 5000);
    return () => clearTimeout(timer);
  }, [latest]);

  async function changeStatus(id: string, status: Status) {
    try {
      await api(`/appointments/${id}/status`, { method: "PATCH", body: { status } });
      setItems((list) => list?.map((a) => (a.id === id ? { ...a, status } : a)) ?? null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-end gap-2">
          <label className="block max-w-xs flex-1">
            <span className="label">{d.date}</span>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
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
        </div>
        <span className={`flex items-center gap-2 text-sm ${live ? "text-teal-700" : "text-slate-400"}`}>
          <span className={`h-2 w-2 rounded-full ${live ? "bg-teal-600" : "bg-slate-300"}`} />
          {live ? d.live : d.offline}
        </span>
      </div>

      {error && <p className="error">{error}</p>}
      {!ready && <p>{d.loading}</p>}
      {ready && view === "week" && items && (
        <WeekView
          items={items}
          meId={me.id}
          start={first}
          timezone={timezone}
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
                  className={`border-t border-slate-100 transition-colors duration-1000 ${latest?.id === a.id ? "bg-teal-50" : ""}`}
                >
                  <td className="py-3 pe-2 font-semibold whitespace-nowrap">{formatTime(a.startsAt, timezone, lang)}</td>
                  <td>
                    {a.patient.name}
                    {/* <bdi dir="ltr"> keeps "+20..." in order without changing the cell's RTL alignment */}
                    <span className="block text-sm text-slate-500">
                      <bdi dir="ltr">{a.patient.phone}</bdi>
                    </span>
                  </td>
                  <td>{lang === "ar" ? a.service.nameAr : a.service.nameEn}</td>
                  <td>{a.staff.name}</td>
                  <td>
                    <select
                      className="input py-1"
                      value={a.status}
                      onChange={(e) => changeStatus(a.id, e.target.value as Status)}
                    >
                      {(Object.keys(t.statuses) as Status[]).map((s) => (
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

      {/* Toast for a new booking. The live region is always there so screen readers announce what appears in it.
          end-4 is a logical position: bottom-right in English, bottom-left in Arabic. */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 sm:start-auto sm:end-4">
        {latest && (
          <div className="rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
            <strong>{d.newBooking}:</strong> <bdi>{latest.patient.name}</bdi> ·{" "}
            {formatDateTime(latest.startsAt, timezone, lang)}
          </div>
        )}
      </div>
    </div>
  );
}
