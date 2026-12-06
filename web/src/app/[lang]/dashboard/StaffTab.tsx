"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Me, type StaffMember } from "@/lib/api";
import { Field } from "../Field";

export function StaffTab({ me, t }: { me: Me; lang: string; t: Dict }) {
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [error, setError] = useState("");
  const canManage = me.role !== "STAFF";
  const d = t.dashboard;

  const load = useCallback(
    () =>
      api<StaffMember[]>("/staff")
        .then(setStaff)
        .catch((err) => setError(errorText(err, t))),
    [t], // t only changes with the language (a new page)
  );
  useEffect(() => {
    load();
  }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api("/staff", { method: "POST", body: Object.fromEntries(new FormData(form)) });
      form.reset();
      setError("");
      load();
    } catch (err) {
      setError(errorText(err, t, { 409: t.dashboard.emailTaken }));
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="error" role="alert">{error}</p>}
      {staff === null && <p>{d.loading}</p>}

      {staff?.map((member) => (
        <div key={member.id} className="card space-y-3">
          <div>
            <p className="font-semibold">{member.name}</p>
            <p className="text-sm text-slate-500">
              <span dir="ltr">{member.email}</span> · {t.roles[member.role]}
            </p>
          </div>
          {canManage && <HoursEditor member={member} t={t} />}
        </div>
      ))}

      {canManage && (
        <form onSubmit={add} className="card grid gap-3 sm:grid-cols-2">
          <Field label={t.auth.name} name="name" autoComplete="off" minLength={2} />
          <Field label={t.auth.email} name="email" type="email" autoComplete="off" dir="ltr" />
          <Field label={t.auth.password} name="password" type="password" autoComplete="new-password" minLength={8} />
          <label className="block">
            <span className="label">{d.role}</span>
            <select name="role" className="input">
              <option value="STAFF">{t.roles.STAFF}</option>
              <option value="ADMIN">{t.roles.ADMIN}</option>
            </select>
          </label>
          <button className="btn sm:col-span-2">{d.add}</button>
        </form>
      )}
    </div>
  );
}

// shortcut: one working block per day in the UI (the API accepts several), add a second row for split shifts later.
function HoursEditor({ member, t }: { member: StaffMember; t: Dict }) {
  const [days, setDays] = useState(() =>
    t.weekdays.map((_, weekday) => {
      const block = member.workingHours.find((h) => h.weekday === weekday);
      return { on: !!block, startTime: block?.startTime ?? "09:00", endTime: block?.endTime ?? "17:00" };
    }),
  );
  const [message, setMessage] = useState("");

  const update = (index: number, change: Partial<(typeof days)[number]>) =>
    setDays((list) => list.map((day, i) => (i === index ? { ...day, ...change } : day)));

  async function save() {
    const blocks = days.flatMap((day, weekday) =>
      day.on ? [{ weekday, startTime: day.startTime, endTime: day.endTime }] : [],
    );
    try {
      await api(`/staff/${member.id}/working-hours`, { method: "PUT", body: blocks });
      setMessage(t.dashboard.saved);
    } catch (err) {
      setMessage(errorText(err, t));
    }
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-slate-700">
        {t.dashboard.workingHours} · {member.name}
      </legend>
      {days.map((day, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <label className="flex w-32 items-center gap-2">
            <input type="checkbox" checked={day.on} onChange={(e) => update(i, { on: e.target.checked })} />
            {t.weekdays[i]}
          </label>
          {day.on ? (
            <>
              <input
                type="time"
                className="input w-32"
                aria-label={`${t.weekdays[i]} ${t.dashboard.from}`}
                value={day.startTime}
                onChange={(e) => update(i, { startTime: e.target.value })}
              />
              <span>–</span>
              <input
                type="time"
                className="input w-32"
                aria-label={`${t.weekdays[i]} ${t.dashboard.to}`}
                value={day.endTime}
                onChange={(e) => update(i, { endTime: e.target.value })}
              />
            </>
          ) : (
            <span className="text-sm text-slate-600">{t.dashboard.dayOff}</span>
          )}
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button onClick={save} className="btn">
          {t.dashboard.save}
        </button>
        <span className="text-sm text-slate-600" role="status">
          {message}
        </span>
      </div>
    </fieldset>
  );
}
