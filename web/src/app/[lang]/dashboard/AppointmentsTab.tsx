"use client";

import { useEffect, useState } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Appointment, type Me, type Status } from "@/lib/api";
import { formatTime, todayIn } from "@/lib/format";

export function AppointmentsTab({ me, lang, t }: { me: Me; lang: string; t: Dict }) {
  const timezone = me.tenant.timezone;
  const [date, setDate] = useState(() => todayIn(timezone));
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the day again
  const [live, setLive] = useState(false);
  const d = t.dashboard;

  useEffect(() => {
    api<Appointment[]>(`/appointments?date=${date}`)
      .then(setItems)
      .catch((err) => setError(errorText(err)));
  }, [date, reload]);

  // Live calendar: the server pushes a message when this clinic's appointments change.
  // EventSource reconnects by itself if the connection drops.
  useEffect(() => {
    const events = new EventSource("/api/appointments/events");
    events.onopen = () => setLive(true);
    events.onerror = () => setLive(false);
    events.onmessage = () => setReload((n) => n + 1);
    return () => events.close();
  }, []);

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
                <tr key={a.id} className="border-t border-slate-100">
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
    </div>
  );
}
