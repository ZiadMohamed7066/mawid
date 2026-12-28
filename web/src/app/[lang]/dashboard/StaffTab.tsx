"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Me, type StaffMember, type TimeOff } from "@/lib/api";
import { addDays, dateIn, formatDate, formatDateTime, formatTime, minutesIn, todayIn } from "@/lib/format";
import { Field } from "../Field";

export function StaffTab({ me, lang, t }: { me: Me; lang: string; t: Dict }) {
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

  const replace = (member: StaffMember) => setStaff((list) => list?.map((s) => (s.id === member.id ? member : s)) ?? null);

  return (
    <div className="space-y-4">
      {error && <p className="error" role="alert">{error}</p>}
      {staff === null && <p>{d.loading}</p>}

      {staff?.map((member) => (
        <div key={member.id} className="card space-y-4">
          <div>
            <p className="font-semibold">{member.name}</p>
            <p className="text-sm text-slate-500">
              <span dir="ltr">{member.email}</span> · {t.roles[member.role]}
            </p>
          </div>
          {canManage && <HoursEditor member={member} t={t} />}
          {canManage && (
            <TimeOffEditor member={member} timezone={me.tenant.timezone} lang={lang} t={t} onChange={replace} />
          )}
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

type Day = { on: boolean; startTime: string; endTime: string; hasBreak: boolean; breakStart: string; breakEnd: string };

// One working block per day, with an optional break. The API stores a break as two blocks (09-13 and 14-17).
function HoursEditor({ member, t }: { member: StaffMember; t: Dict }) {
  const d = t.dashboard;
  const [days, setDays] = useState<Day[]>(() =>
    t.weekdays.map((_, weekday) => {
      const blocks = member.workingHours.filter((h) => h.weekday === weekday); // sorted by start time
      const first = blocks[0];
      const last = blocks[blocks.length - 1];
      return {
        on: !!first,
        startTime: first?.startTime ?? "09:00",
        endTime: last?.endTime ?? "17:00",
        hasBreak: blocks.length > 1,
        breakStart: blocks.length > 1 ? first.endTime : "13:00",
        breakEnd: blocks.length > 1 ? blocks[1].startTime : "14:00",
      };
    }),
  );
  const [message, setMessage] = useState("");

  const update = (index: number, change: Partial<Day>) =>
    setDays((list) => list.map((day, i) => (i === index ? { ...day, ...change } : day)));

  async function save() {
    // "HH:mm" strings compare correctly as text.
    const wrongBreak = days.some(
      (day) =>
        day.on &&
        day.hasBreak &&
        !(day.startTime < day.breakStart && day.breakStart < day.breakEnd && day.breakEnd < day.endTime),
    );
    if (wrongBreak) return setMessage(d.breakInvalid);
    const blocks = days.flatMap((day, weekday) => {
      if (!day.on) return [];
      if (!day.hasBreak) return [{ weekday, startTime: day.startTime, endTime: day.endTime }];
      return [
        { weekday, startTime: day.startTime, endTime: day.breakStart },
        { weekday, startTime: day.breakEnd, endTime: day.endTime },
      ];
    });
    try {
      await api(`/staff/${member.id}/working-hours`, { method: "PUT", body: blocks });
      setMessage(d.saved);
    } catch (err) {
      setMessage(errorText(err, t));
    }
  }

  const timeInput = (i: number, key: "startTime" | "endTime" | "breakStart" | "breakEnd", label: string) => (
    <input
      type="time"
      className="input w-32"
      aria-label={`${t.weekdays[i]} ${label}`}
      value={days[i][key]}
      onChange={(e) => update(i, { [key]: e.target.value })}
    />
  );

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-slate-700">
        {d.workingHours} · {member.name}
      </legend>
      {days.map((day, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <label className="flex w-32 items-center gap-2">
            <input type="checkbox" checked={day.on} onChange={(e) => update(i, { on: e.target.checked })} />
            {t.weekdays[i]}
          </label>
          {day.on ? (
            <>
              {timeInput(i, "startTime", d.from)}
              <span>–</span>
              {timeInput(i, "endTime", d.to)}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={day.hasBreak}
                  onChange={(e) => update(i, { hasBreak: e.target.checked })}
                />
                {d.break}
              </label>
              {day.hasBreak && (
                <>
                  {timeInput(i, "breakStart", `${d.break} ${d.from}`)}
                  <span>–</span>
                  {timeInput(i, "breakEnd", `${d.break} ${d.to}`)}
                </>
              )}
            </>
          ) : (
            <span className="text-sm text-slate-600">{d.dayOff}</span>
          )}
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button onClick={save} className="btn">
          {d.save}
        </button>
        <span className="text-sm text-slate-600" role="status">
          {message}
        </span>
      </div>
    </fieldset>
  );
}

/** "Friday 12 December – Saturday 13 December" for whole days off, else both dates with times. */
export function formatTimeOff(off: TimeOff, timezone: string, lang: string) {
  const wholeDays = minutesIn(off.startsAt, timezone) === 0 && minutesIn(off.endsAt, timezone) === 0;
  const first = dateIn(off.startsAt, timezone);
  if (!wholeDays) {
    // Same day: "Monday 7 December, 09:00 – 11:00"
    if (first === dateIn(off.endsAt, timezone))
      return `${formatDate(first, lang)}${lang === "ar" ? "،" : ","} ${formatTime(off.startsAt, timezone, lang)} – ${formatTime(off.endsAt, timezone, lang)}`;
    return `${formatDateTime(off.startsAt, timezone, lang)} – ${formatDateTime(off.endsAt, timezone, lang)}`;
  }
  const last = addDays(dateIn(off.endsAt, timezone), -1); // it ends at 00:00 the day after
  return first === last ? formatDate(first, lang) : `${formatDate(first, lang)} – ${formatDate(last, lang)}`;
}

type Clash = { id: string; startsAt: string; patient: { name: string } };

// Holidays, sick days, a few hours away. Patients can't book these times and visits can't be moved into them.
function TimeOffEditor(props: {
  member: StaffMember;
  timezone: string;
  lang: string;
  t: Dict;
  onChange: (member: StaffMember) => void;
}) {
  const { member, timezone, lang, t, onChange } = props;
  const d = t.dashboard;
  const today = todayIn(timezone);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [wholeDay, setWholeDay] = useState(true);
  const [fromTime, setFromTime] = useState("09:00");
  const [toTime, setToTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const [clashes, setClashes] = useState<Clash[]>([]); // visits already booked inside the new time off
  const [error, setError] = useState("");

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A whole day off runs from 00:00 to 00:00 the day after the last day, on the clinic's clock.
    const range = wholeDay
      ? { from: `${fromDate}T00:00`, to: `${addDays(toDate, 1)}T00:00` }
      : { from: `${fromDate}T${fromTime}`, to: `${toDate}T${toTime}` };
    try {
      const res = await api<{ member: StaffMember; clashes: Clash[] }>(`/staff/${member.id}/time-off`, {
        method: "POST",
        body: { ...range, ...(reason.trim() && { reason: reason.trim() }) },
      });
      onChange(res.member);
      setClashes(res.clashes);
      setReason("");
      setError("");
    } catch (err) {
      setError(errorText(err, t, { 400: d.timeOffInvalid }));
    }
  }

  async function remove(off: TimeOff) {
    try {
      onChange(await api<StaffMember>(`/staff/${member.id}/time-off/${off.id}`, { method: "DELETE" }));
      setClashes([]);
      setError("");
    } catch (err) {
      setError(errorText(err, t));
    }
  }

  return (
    // The line sits on a wrapper: a fieldset's own border would cut through its legend.
    <div className="border-t border-slate-200 pt-4">
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-slate-700">
        {d.timeOff} · {member.name}
      </legend>
      <p className="text-sm text-slate-600">{d.timeOffHint}</p>

      {member.timeOff.length ? (
        <ul className="space-y-1">
          {member.timeOff.map((off) => (
            <li key={off.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>
                {formatTimeOff(off, timezone, lang)}
                {off.reason && (
                  <span className="text-slate-600">
                    {" · "}
                    <bdi>{off.reason}</bdi>
                  </span>
                )}
              </span>
              <button
                type="button"
                className="text-red-700 underline"
                aria-label={`${d.delete}: ${formatTimeOff(off, timezone, lang)}`}
                onClick={() => remove(off)}
              >
                {d.delete}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">{d.noTimeOff}</p>
      )}

      {clashes.length > 0 && (
        <div className="notice text-sm" role="status">
          <p>{d.clashes}</p>
          <ul className="list-inside list-disc">
            {clashes.map((c) => (
              <li key={c.id}>
                {formatDateTime(c.startsAt, timezone, lang)} · <bdi>{c.patient.name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={add} className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">{d.fromDate}</span>
          <input
            type="date"
            className="input"
            required
            min={today}
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              if (toDate < e.target.value) setToDate(e.target.value); // "to" never before "from"
            }}
          />
        </label>
        <label className="block">
          <span className="label">{d.toDate}</span>
          <input
            type="date"
            className="input"
            required
            min={fromDate}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={wholeDay} onChange={(e) => setWholeDay(e.target.checked)} />
          {d.wholeDay}
        </label>
        {!wholeDay && (
          <>
            <label className="block">
              <span className="label">{d.startsAt}</span>
              <input
                type="time"
                className="input"
                required
                value={fromTime}
                onChange={(e) => setFromTime(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="label">{d.endsAt}</span>
              <input
                type="time"
                className="input"
                required
                value={toTime}
                onChange={(e) => setToTime(e.target.value)}
              />
            </label>
          </>
        )}
        <label className="block">
          <span className="label">{d.reason}</span>
          <input className="input" maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button className="btn">{d.addTimeOff}</button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
    </div>
  );
}
