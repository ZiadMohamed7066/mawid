import { DateTime } from 'luxon';

// Pure functions (no database), so they are easy to unit-test. See availability.spec.ts.

export type Block = { startTime: string; endTime: string }; // "09:00", in the clinic's timezone
export type Busy = { startsAt: Date; endsAt: Date }; // existing appointments

/** Free start times (UTC ISO strings) for one staff member on one day. */
export function freeSlots(opts: {
  date: string; // "2026-12-07", a day in the clinic's timezone
  timezone: string; // "Africa/Cairo"
  blocks: Block[];
  durationMin: number;
  busy: Busy[];
  now: Date;
}): string[] {
  const slots: string[] = [];
  const step = { minutes: opts.durationMin };

  for (const block of opts.blocks) {
    const blockEnd = DateTime.fromISO(`${opts.date}T${block.endTime}`, {
      zone: opts.timezone,
    });
    let start = DateTime.fromISO(`${opts.date}T${block.startTime}`, {
      zone: opts.timezone,
    });

    // Back-to-back slots, each as long as the service, that fit fully inside the block.
    while (start.plus(step).toMillis() <= blockEnd.toMillis()) {
      const slotStart = start.toJSDate();
      const slotEnd = start.plus(step).toJSDate();
      const overlaps = opts.busy.some(
        (b) => b.startsAt < slotEnd && slotStart < b.endsAt,
      );
      if (slotStart > opts.now && !overlaps)
        slots.push(slotStart.toISOString());
      start = start.plus(step);
    }
  }
  return slots.sort();
}

/** 0 = Sunday ... 6 = Saturday, for a date in the given timezone. */
export function weekdayOf(date: string, timezone: string) {
  return DateTime.fromISO(date, { zone: timezone }).weekday % 7; // luxon: Monday=1 ... Sunday=7
}

/** The UTC start and end of a calendar day in the clinic's timezone. */
export function dayRange(date: string, timezone: string) {
  const day = DateTime.fromISO(date, { zone: timezone });
  // The next day's own midnight, not start + 1 day: when midnight doesn't exist (Egypt's spring
  // switch, the day starts at 01:00), adding a day would keep 01:00 and swallow the next day's first hour.
  return {
    from: day.startOf('day').toJSDate(),
    to: day.plus({ days: 1 }).startOf('day').toJSDate(),
  };
}

/** The calendar date ("2026-12-07") of an instant, as seen in the clinic's timezone. */
export function localDate(instant: Date, timezone: string) {
  return DateTime.fromJSDate(instant, { zone: timezone }).toISODate()!;
}

/** The instant of a wall-clock time ("2026-12-07", "10:15") in the clinic's timezone. */
export function atLocalTime(date: string, time: string, timezone: string) {
  return DateTime.fromISO(`${date}T${time}`, { zone: timezone }).toJSDate();
}

/** True if start..end lies fully inside one of the working-hours blocks of that day. */
export function insideHours(opts: {
  date: string;
  timezone: string;
  blocks: Block[];
  start: Date;
  end: Date;
}) {
  return opts.blocks.some(
    (b) =>
      atLocalTime(opts.date, b.startTime, opts.timezone) <= opts.start &&
      opts.end <= atLocalTime(opts.date, b.endTime, opts.timezone),
  );
}
