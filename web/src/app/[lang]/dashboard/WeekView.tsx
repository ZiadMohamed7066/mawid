"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, type Appointment, type StaffMember, type TimeOff } from "@/lib/api";
import { WhatsAppLink } from "./WhatsAppLink";
import {
  addDays,
  dateIn,
  formatDateTime,
  formatDay,
  formatHour,
  formatTime,
  hhmm,
  minutesIn,
  todayIn,
  weekdayOfDate,
} from "@/lib/format";

const HOUR_PX = 96; // height of one hour in the grid: a 15-minute visit is 24px, the minimum touch target (WCAG 2.5.8)
const SNAP = 15; // a drop lands on a quarter hour

type Drag = {
  appointment: Appointment;
  length: number; // minutes
  grab: number; // minutes between the visit's start and where it was grabbed
  day: number; // 0..6, the column under the pointer
  start: number; // minutes since midnight, the new start under the pointer
  startX: number;
  startY: number;
  moved: boolean; // false while it is still just a click
  saving: boolean;
};

/**
 * One doctor's week as a time grid. Upcoming visits can be dragged to another time or day.
 * Times are on the clinic's clock: the API turns "date + HH:mm" into the real instant (also on DST days).
 */
export function WeekView(props: {
  items: Appointment[];
  meId: string; // the logged-in user: a doctor sees their own week first
  start: string; // the first day, "2026-12-05"
  timezone: string;
  clinicName: string; // for the WhatsApp reminder text
  lang: string;
  t: Dict;
  onMoved: (appointment: Appointment) => void;
}) {
  const { items, meId, start, timezone, clinicName, lang, t, onMoved } = props;
  const d = t.dashboard;
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [staffId, setStaffId] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState("");
  const columns = useRef<(HTMLDivElement | null)[]>([]);
  const [open, setOpen] = useState<Appointment | null>(null); // the visit whose panel is open (click alternative to dragging)
  const dragged = useRef(false); // the click that ends a drag must not also open the panel
  // After a move the visit may be drawn in another day's column (a new element), so keyboard focus would fall
  // back to the page. This puts it back on the moved visit once the grid shows its new place.
  const refocus = useRef(""); // id of the visit that just moved
  useEffect(() => {
    if (!refocus.current) return;
    document.querySelector<HTMLElement>(`[data-visit="${refocus.current}"]`)?.focus();
    refocus.current = "";
  }, [items]); // runs once the moved visit is in the list (and so on screen) at its new place

  useEffect(() => {
    api<StaffMember[]>("/staff")
      .then((list) => {
        setStaff(list);
        // Your own week if you see patients, else the first doctor with working hours (reception has none).
        const works = list.filter((s) => s.workingHours.length);
        setStaffId((works.find((s) => s.id === meId) ?? works[0] ?? list[0])?.id ?? "");
      })
      .catch((err) => setError(errorText(err, t)));
  }, [meId, t]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const member = staff?.find((s) => s.id === staffId);
  const visits = items.filter((a) => a.staff.id === staffId && a.status !== "CANCELLED");
  const startMin = (a: Appointment) => minutesIn(a.startsAt, timezone);
  const lengthOf = (a: Appointment) => (Date.parse(a.endsAt) - Date.parse(a.startsAt)) / 60_000;

  // Hours shown: the doctor's working hours (9-17 if none), widened to fit every visit of the week.
  const hours = member?.workingHours ?? [];
  const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const edges = [
    ...hours.flatMap((h) => [toMin(h.startTime), toMin(h.endTime)]),
    ...visits.flatMap((a) => [startMin(a), startMin(a) + lengthOf(a)]),
  ];
  const firstHour = edges.length ? Math.floor(Math.min(...edges) / 60) : 9;
  const lastHour = edges.length ? Math.ceil(Math.max(...edges) / 60) : 17;
  const top = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR_PX;

  // The part of a time off that falls on `day`, in minutes since midnight, cut to the hours shown (or null).
  const offOn = (off: TimeOff, day: string) => {
    const first = dateIn(off.startsAt, timezone);
    const last = dateIn(off.endsAt, timezone);
    if (day < first || day > last) return null;
    const from = Math.max(day === first ? minutesIn(off.startsAt, timezone) : 0, firstHour * 60);
    const to = Math.min(day === last ? minutesIn(off.endsAt, timezone) : 24 * 60, lastHour * 60);
    return from < to ? { from, to } : null;
  };

  const now = new Date().toISOString();
  const canMove = (a: Appointment) => (a.status === "BOOKED" || a.status === "CONFIRMED") && a.startsAt > now;

  // Minutes since midnight under the pointer, inside column `day`.
  const minutesAt = (day: number, clientY: number) => {
    const rect = columns.current[day]!.getBoundingClientRect();
    return firstHour * 60 + ((clientY - rect.top) / HOUR_PX) * 60;
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>, a: Appointment, day: number) {
    dragged.current = false;
    if (!canMove(a) || drag?.saving) return;
    event.currentTarget.setPointerCapture(event.pointerId); // keep getting moves even outside the block
    const begin = startMin(a);
    // Measured on the block itself, so it stays right even if the page above shifts.
    const block = event.currentTarget.getBoundingClientRect();
    setDrag({
      appointment: a,
      length: lengthOf(a),
      grab: ((event.clientY - block.top) / HOUR_PX) * 60,
      day,
      start: begin,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      saving: false,
    });
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag || drag.saving) return;
    // The column under the pointer, by its real position on screen (so it also works right-to-left).
    const found = columns.current.findIndex((col) => {
      const rect = col?.getBoundingClientRect();
      return rect && event.clientX >= rect.left && event.clientX < rect.right;
    });
    const day = found === -1 ? drag.day : found;
    const wanted = Math.round((minutesAt(day, event.clientY) - drag.grab) / SNAP) * SNAP;
    const latest = lastHour * 60 - drag.length;
    const moved = drag.moved || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
    setDrag({ ...drag, day, start: Math.min(Math.max(wanted, firstHour * 60), latest), moved });
  }

  // Keyboard instead of a mouse: Tab to a visit, arrows move it (up/down 15 minutes, left/right a day,
  // following the reading direction), Enter saves, Escape cancels. The same preview and save as dragging.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>, a: Appointment, day: number) {
    const current = drag?.appointment.id === a.id ? drag : null;
    // Enter or Space with no keyboard move going on = a click: open the visit's panel.
    if ((event.key === "Enter" || event.key === " ") && !current?.moved) {
      event.preventDefault();
      return setOpen(a);
    }
    if (!canMove(a) || drag?.saving) return;
    if (event.key === "Escape") return setDrag(null);
    if (event.key === "Enter") {
      event.preventDefault();
      return void drop();
    }
    const later = lang === "ar" ? "ArrowLeft" : "ArrowRight"; // the next day is on the left in Arabic
    const earlier = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    const [dDay, dMin] =
      { ArrowUp: [0, -SNAP], ArrowDown: [0, SNAP], [later]: [1, 0], [earlier]: [-1, 0] }[event.key] ?? [];
    if (dDay === undefined) return;
    event.preventDefault(); // the arrows should not scroll the page
    const from = current ?? {
      appointment: a,
      length: lengthOf(a),
      grab: 0,
      day,
      start: startMin(a),
      startX: 0,
      startY: 0,
      moved: true,
      saving: false,
    };
    const start = Math.min(Math.max(from.start + dMin, firstHour * 60), lastHour * 60 - from.length);
    setDrag({ ...from, moved: true, day: Math.min(Math.max(from.day + dDay, 0), 6), start });
  }

  // Save the new place (end of a drag, or Enter). A click without moving does nothing.
  async function drop() {
    if (!drag || drag.saving) return;
    const a = drag.appointment;
    const unchanged = days[drag.day] === dateIn(a.startsAt, timezone) && drag.start === startMin(a);
    if (!drag.moved || unchanged) return setDrag(null);

    setDrag({ ...drag, saving: true }); // the ghost stays in place until the server answers
    try {
      const moved = await api<Appointment>(`/appointments/${a.id}`, {
        method: "PATCH",
        body: { date: days[drag.day], time: hhmm(drag.start) },
      });
      refocus.current = moved.id;
      onMoved(moved);
      setError(""); // cleared only now: removing it mid-drag would shift the grid under the pointer
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? d.moveFailed : errorText(err, t));
    }
    setDrag(null);
  }

  if (!staff) return <p>{error || d.loading}</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">{d.doctor}</span>
          <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <p className="pb-2 text-sm text-slate-500">{hours.length ? d.moveHint : d.noHours}</p>
        <span id="keys-move" className="sr-only">
          {d.moveKeys}
        </span>
        <span id="keys-details" className="sr-only">
          {d.detailsKey}
        </span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {open && (
        <VisitPanel
          appointment={open}
          movable={canMove(open)}
          timezone={timezone}
          clinicName={clinicName}
          lang={lang}
          t={t}
          onClose={() => setOpen(null)}
          onMoved={(moved) => {
            refocus.current = moved.id;
            onMoved(moved);
            setOpen(null);
          }}
        />
      )}

      {/* On narrow screens the grid scrolls sideways instead of squeezing seven days. */}
      <div className="overflow-x-auto">
        <div className="grid min-w-[720px] grid-cols-[3.5rem_repeat(7,1fr)]">
          <div />
          {days.map((day) => (
            <div
              key={day}
              className={`pb-2 text-center text-sm font-semibold ${day === todayIn(timezone) ? "text-teal-700" : "text-slate-600"}`}
            >
              {formatDay(day, lang)}
            </div>
          ))}

          {/* Hour labels */}
          <div className="relative" style={{ height: (lastHour - firstHour) * HOUR_PX }}>
            {Array.from({ length: lastHour - firstHour }, (_, i) => (
              <span key={i} className="absolute -translate-y-2 text-xs text-slate-600" style={{ top: i * HOUR_PX }}>
                {formatHour(firstHour + i, lang)}
              </span>
            ))}
          </div>

          {days.map((day, i) => (
            <div
              key={day}
              ref={(el) => {
                columns.current[i] = el;
              }}
              className="relative border-s border-slate-200 bg-slate-100"
              style={{
                height: (lastHour - firstHour) * HOUR_PX,
                // hour lines
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_PX - 1}px, rgb(226 232 240) ${HOUR_PX - 1}px ${HOUR_PX}px)`,
              }}
            >
              {/* Working hours are white, the rest stays grey: you can see where a visit may go. */}
              {hours
                .filter((h) => h.weekday === weekdayOfDate(day))
                .map((h) => (
                  <div
                    key={h.startTime}
                    className="absolute inset-x-0 bg-white/80"
                    style={{ top: top(toMin(h.startTime)), height: top(toMin(h.endTime)) - top(toMin(h.startTime)) }}
                  />
                ))}

              {/* Time off is striped: nothing can be booked or moved there. */}
              {member?.timeOff.map((off) => {
                const part = offOn(off, day);
                if (!part) return null;
                return (
                  <div
                    key={off.id}
                    className="absolute inset-x-0 overflow-hidden p-1"
                    style={{
                      top: top(part.from),
                      height: top(part.to) - top(part.from),
                      backgroundImage:
                        "repeating-linear-gradient(45deg, rgb(203 213 225) 0 6px, rgb(241 245 249) 6px 12px)",
                    }}
                  >
                    <span className="inline-block rounded bg-white/90 px-1 text-xs leading-4 font-semibold text-slate-700">
                      {d.off}
                      {off.reason && " · "}
                      {off.reason && <bdi>{off.reason}</bdi>}
                    </span>
                  </div>
                );
              })}

              {visits
                .filter((a) => dateIn(a.startsAt, timezone) === day)
                .map((a) => {
                  const dragging = drag?.appointment.id === a.id && drag.moved;
                  return (
                    <div
                      key={a.id}
                      data-visit={a.id}
                      onPointerDown={(e) => onPointerDown(e, a, i)}
                      onPointerMove={onPointerMove}
                      onPointerUp={() => {
                        if (drag?.moved) dragged.current = true;
                        void drop();
                      }}
                      onClick={() => (dragged.current ? (dragged.current = false) : setOpen(a))}
                      onPointerCancel={() => setDrag(null)}
                      onKeyDown={(e) => onKeyDown(e, a, i)}
                      // Tabbing away cancels this visit's keyboard move. Only this visit's: pressing the mouse on
                      // another visit also blurs this one, and must not cancel the drag that just started there.
                      onBlur={() => setDrag((cur) => (cur?.appointment.id === a.id && !cur.saving ? null : cur))}
                      // Every visit can be reached and opened from the keyboard (details); only upcoming ones move.
                      tabIndex={0}
                      role="button"
                      // The name starts with the visible text, word for word (WCAG 2.5.3: a voice-control user says
                      // what they see), then the day and time (a screen reader doesn't announce the column). The keys
                      // are a description, read after a pause, so they aren't repeated inside every visit's name.
                      aria-label={`${a.patient.name} ${lang === "ar" ? a.service.nameAr : a.service.nameEn}${lang === "ar" ? "، " : ", "}${formatDateTime(a.startsAt, timezone, lang)}`}
                      aria-describedby={canMove(a) ? "keys-move" : "keys-details"}
                      title={`${formatTime(a.startsAt, timezone, lang)} · ${a.patient.name} · ${lang === "ar" ? a.service.nameAr : a.service.nameEn}`}
                      className={`absolute inset-x-1 overflow-hidden rounded-md px-1.5 text-xs leading-4 select-none ${
                        canMove(a)
                          ? "cursor-grab touch-none bg-teal-700 text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-900"
                          : "bg-slate-300 text-slate-700"
                      } ${dragging ? "opacity-30" : ""}`}
                      // 2px less than the real length leaves a gap between back-to-back visits
                      style={{ top: top(startMin(a)), height: (lengthOf(a) / 60) * HOUR_PX - 2 }}
                    >
                      <bdi className="block truncate font-semibold">{a.patient.name}</bdi>
                      {/* a real space, so the visible text reads "name service" (not "nameservice") */}{" "}
                      {lengthOf(a) >= 30 && (
                        <span className="block truncate opacity-90">
                          {lang === "ar" ? a.service.nameAr : a.service.nameEn}
                        </span>
                      )}
                    </div>
                  );
                })}

              {/* Where the visit will land (read out by screen readers while moving with the keyboard) */}
              {drag?.moved && drag.day === i && (
                <div
                  role="status"
                  className={`pointer-events-none absolute inset-x-1 rounded-md border-2 border-dashed border-teal-700 bg-teal-100/80 px-1.5 text-xs font-semibold text-teal-900 ${drag.saving ? "animate-pulse" : ""}`}
                  style={{ top: top(drag.start), height: top(drag.start + drag.length) - top(drag.start) }}
                >
                  <bdi dir="ltr">{hhmm(drag.start)}</bdi>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A visit's details, opened by clicking it (or Enter/Space). For upcoming visits it can also move them with a
 * date and a time field: the same move as dragging, for anyone who can't drag (WCAG 2.5.7).
 * The browser's own modal <dialog>: focus stays inside, Escape closes it, focus returns to the visit after.
 */
function VisitPanel(props: {
  appointment: Appointment;
  movable: boolean;
  timezone: string;
  clinicName: string;
  lang: string;
  t: Dict;
  onClose: () => void;
  onMoved: (appointment: Appointment) => void;
}) {
  const { appointment: a, movable, timezone, clinicName, lang, t, onClose, onMoved } = props;
  const d = t.dashboard;
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(dateIn(a.startsAt, timezone));
  const [time, setTime] = useState(hhmm(minutesIn(a.startsAt, timezone)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      onMoved(await api<Appointment>(`/appointments/${a.id}`, { method: "PATCH", body: { date, time } }));
    } catch (err) {
      setError(errorText(err, t, { 409: d.moveFailed }));
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="visit-title"
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl p-5 shadow-xl backdrop:bg-slate-900/50"
    >
      <h2 id="visit-title" className="text-lg font-bold">
        <bdi>{a.patient.name}</bdi>
      </h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-600">{d.time}</dt>
        <dd>{formatDateTime(a.startsAt, timezone, lang)}</dd>
        <dt className="text-slate-600">{d.service}</dt>
        <dd>{lang === "ar" ? a.service.nameAr : a.service.nameEn}</dd>
        <dt className="text-slate-600">{t.booking.phone}</dt>
        <dd className="flex flex-wrap items-center gap-x-3">
          <bdi dir="ltr">{a.patient.phone}</bdi>
          <WhatsAppLink appointment={a} clinicName={clinicName} timezone={timezone} lang={lang} t={t} />
        </dd>
        <dt className="text-slate-600">{d.status}</dt>
        <dd>{t.statuses[a.status]}</dd>
      </dl>

      {movable ? (
        <form onSubmit={save} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
          <p className="font-semibold">{d.moveTo}</p>
          <div className="flex flex-wrap gap-3">
            <label className="block flex-1">
              <span className="label">{d.date}</span>
              <input
                type="date"
                className="input"
                required
                min={todayIn(timezone)}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="label">{d.time}</span>
              <input
                type="time"
                className="input"
                required
                step={SNAP * 60}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={busy}>
              {d.save}
            </button>
            <button type="button" className="btn-light" onClick={() => dialog.current?.close()}>
              {d.close}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-slate-600">{d.cantMove}</p>
          <button type="button" className="btn-light" onClick={() => dialog.current?.close()}>
            {d.close}
          </button>
        </div>
      )}
    </dialog>
  );
}
