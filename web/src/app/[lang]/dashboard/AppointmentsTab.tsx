"use client";

import { useEffect, useRef, useState } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Appointment, type AppointmentChange, type Me, type Status } from "@/lib/api";
import { dateIn, formatDateTime, formatTime, todayIn } from "@/lib/format";

// ISO times from the API all have the same format, so comparing the text sorts them by time.
const byTime = (a: Appointment, b: Appointment) => a.startsAt.localeCompare(b.startsAt);

export function AppointmentsTab({ me, lang, t }: { me: Me; lang: string; t: Dict }) {
  const timezone = me.tenant.timezone;
  const [date, setDate] = useState(() => todayIn(timezone));
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the day again
  const [live, setLive] = useState(false);
  const [latest, setLatest] = useState<Appointment | null>(null); // newest booking: highlighted row + toast
  const shownDate = useRef(date); // the live listener reads the current date without reconnecting
  const d = t.dashboard;

  useEffect(() => {
    shownDate.current = date;
    api<Appointment[]>(`/appointments?date=${date}`)
      .then(setItems)
      .catch((err) => setError(errorText(err)));
  }, [date, reload]);

  // Live calendar: the server sends each changed appointment, and we update just that row.
  // EventSource reconnects by itself if the connection drops.
  useEffect(() => {
    const events = new EventSource("/api/appointments/events");
    let dropped = false;
    events.onopen = () => {
      setLive(true);
      if (dropped) setReload((n) => n + 1); // changes may have happened while we were disconnected
    };
    events.onerror = () => {
      setLive(false);
      dropped = true;
    };
    events.onmessage = (event) => {
      const { type, appointment } = JSON.parse(event.data) as AppointmentChange;
      // "Which day" is decided in the clinic's timezone, not the browser's.
      const onShownDay = dateIn(appointment.startsAt, timezone) === shownDate.current;
      setItems((list) => {
        if (!list) return list; // still loading: the fetch will include it
        const others = list.filter((a) => a.id !== appointment.id); // replacing (not adding) makes repeats harmless
        return onShownDay ? [...others, appointment].sort(byTime) : others;
      });
      if (type === "booked") setLatest(appointment); // only patients book, so this is never your own action
    };
    return () => events.close();
  }, [timezone]);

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
      <div className="flex items-end justify-between gap-3">
        <label className="block max-w-xs flex-1">
          <span className="label">{d.date}</span>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <span className={`flex items-center gap-2 text-sm ${live ? "text-teal-700" : "text-slate-400"}`}>
          <span className={`h-2 w-2 rounded-full ${live ? "bg-teal-600" : "bg-slate-300"}`} />
          {live ? d.live : d.offline}
        </span>
      </div>

      {error && <p className="error">{error}</p>}
      {items === null && <p>{d.loading}</p>}
      {items?.length === 0 && <p className="text-slate-500">{d.noAppointments}</p>}

      {!!items?.length && (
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
                  <td className="py-3 font-semibold">{formatTime(a.startsAt, timezone, lang)}</td>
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
