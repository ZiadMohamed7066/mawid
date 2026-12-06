"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Dict } from "@/i18n";
import { api, ApiError, errorText, type Appointment, type StaffMember } from "@/lib/api";
import {
  addDays,
  dateIn,
  formatDay,
  formatHour,
  formatTime,
  hhmm,
  minutesIn,
  todayIn,
  weekdayOfDate,
} from "@/lib/format";

const HOUR_PX = 64; // height of one hour in the grid (a 15-minute visit gets 16px)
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
  lang: string;
  t: Dict;
  onMoved: (appointment: Appointment) => void;
}) {
  const { items, meId, start, timezone, lang, t, onMoved } = props;
  const d = t.dashboard;
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [staffId, setStaffId] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState("");
  const columns = useRef<(HTMLDivElement | null)[]>([]);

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

  const now = new Date().toISOString();
  const canMove = (a: Appointment) => (a.status === "BOOKED" || a.status === "CONFIRMED") && a.startsAt > now;

  // Minutes since midnight under the pointer, inside column `day`.
  const minutesAt = (day: number, clientY: number) => {
    const rect = columns.current[day]!.getBoundingClientRect();
    return firstHour * 60 + ((clientY - rect.top) / HOUR_PX) * 60;
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>, a: Appointment, day: number) {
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
    if (!canMove(a) || drag?.saving) return;
    const current = drag?.appointment.id === a.id ? drag : null;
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
      </div>
      {error && <p className="error">{error}</p>}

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
              <span key={i} className="absolute -translate-y-2 text-xs text-slate-400" style={{ top: i * HOUR_PX }}>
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

              {visits
                .filter((a) => dateIn(a.startsAt, timezone) === day)
                .map((a) => {
                  const dragging = drag?.appointment.id === a.id && drag.moved;
                  return (
                    <div
                      key={a.id}
                      onPointerDown={(e) => onPointerDown(e, a, i)}
                      onPointerMove={onPointerMove}
                      onPointerUp={drop}
                      onPointerCancel={() => setDrag(null)}
                      onKeyDown={(e) => onKeyDown(e, a, i)}
                      // Tabbing away cancels this visit's keyboard move. Only this visit's: pressing the mouse on
                      // another visit also blurs this one, and must not cancel the drag that just started there.
                      onBlur={() => setDrag((cur) => (cur?.appointment.id === a.id && !cur.saving ? null : cur))}
                      tabIndex={canMove(a) ? 0 : -1}
                      role={canMove(a) ? "button" : undefined}
                      aria-label={`${formatTime(a.startsAt, timezone, lang)} · ${a.patient.name} · ${lang === "ar" ? a.service.nameAr : a.service.nameEn}${canMove(a) ? ` · ${d.moveKeys}` : ""}`}
                      title={`${formatTime(a.startsAt, timezone, lang)} · ${a.patient.name} · ${lang === "ar" ? a.service.nameAr : a.service.nameEn}`}
                      className={`absolute inset-x-1 overflow-hidden rounded-md px-1.5 text-xs leading-4 select-none ${
                        canMove(a)
                          ? "cursor-grab touch-none bg-teal-600 text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-900"
                          : "bg-slate-300 text-slate-700"
                      } ${dragging ? "opacity-30" : ""}`}
                      // 2px less than the real length leaves a gap between back-to-back visits
                      style={{ top: top(startMin(a)), height: (lengthOf(a) / 60) * HOUR_PX - 2 }}
                    >
                      <bdi className="block truncate font-semibold">{a.patient.name}</bdi>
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
