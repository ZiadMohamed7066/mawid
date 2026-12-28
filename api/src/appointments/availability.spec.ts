import {
  dayRange,
  freeSlots,
  insideHours,
  localDate,
  weekdayOf,
} from './availability.js';

// 2026-12-07 is a Monday. Cairo is UTC+2 in December, Riyadh is UTC+3 all year.
const base = {
  date: '2026-12-07',
  timezone: 'Africa/Cairo',
  blocks: [{ startTime: '09:00', endTime: '11:00' }],
  durationMin: 30,
  busy: [],
  now: new Date('2026-12-01T00:00:00Z'),
};

describe('freeSlots', () => {
  it('splits a block into back-to-back slots, converted to UTC', () => {
    expect(freeSlots(base)).toEqual([
      '2026-12-07T07:00:00.000Z',
      '2026-12-07T07:30:00.000Z',
      '2026-12-07T08:00:00.000Z',
      '2026-12-07T08:30:00.000Z',
    ]);
  });

  it('drops slots that would run past the end of the block', () => {
    expect(freeSlots({ ...base, durationMin: 45 })).toEqual([
      '2026-12-07T07:00:00.000Z',
      '2026-12-07T07:45:00.000Z',
    ]);
  });

  it('removes slots that overlap an existing appointment', () => {
    const busy = [
      {
        startsAt: new Date('2026-12-07T07:15:00Z'),
        endsAt: new Date('2026-12-07T07:45:00Z'),
      },
    ];
    expect(freeSlots({ ...base, busy })).toEqual([
      '2026-12-07T08:00:00.000Z',
      '2026-12-07T08:30:00.000Z',
    ]);
  });

  it('removes slots in the past', () => {
    expect(
      freeSlots({ ...base, now: new Date('2026-12-07T08:00:00Z') }),
    ).toEqual(['2026-12-07T08:30:00.000Z']);
  });

  it('uses the clinic timezone', () => {
    expect(freeSlots({ ...base, timezone: 'Asia/Riyadh' })[0]).toBe(
      '2026-12-07T06:00:00.000Z',
    );
  });

  it('follows Egypt summer time (UTC+3 in July)', () => {
    const july = {
      ...base,
      date: '2026-07-06',
      now: new Date('2026-07-01T00:00:00Z'),
    };
    expect(freeSlots(july)[0]).toBe('2026-07-06T06:00:00.000Z');
  });
});

describe('date helpers', () => {
  it('weekdayOf uses 0 = Sunday', () => {
    expect(weekdayOf('2026-12-06', 'Africa/Cairo')).toBe(0); // Sunday
    expect(weekdayOf('2026-12-07', 'Africa/Cairo')).toBe(1); // Monday
  });

  it('dayRange covers the local day in UTC', () => {
    expect(dayRange('2026-12-07', 'Africa/Cairo')).toEqual({
      from: new Date('2026-12-06T22:00:00Z'),
      to: new Date('2026-12-07T22:00:00Z'),
    });
  });

  it('localDate reads the date in the clinic timezone', () => {
    expect(localDate(new Date('2026-12-06T23:00:00Z'), 'Africa/Cairo')).toBe(
      '2026-12-07',
    );
  });
});

describe('insideHours', () => {
  const day = {
    date: '2026-12-07',
    timezone: 'Africa/Cairo',
    blocks: base.blocks,
  }; // 09:00-11:00 = 07:00-09:00 UTC

  it('accepts a visit fully inside a block, also at its very edges', () => {
    const start = new Date('2026-12-07T08:30:00Z'); // 10:30 in Cairo
    expect(
      insideHours({ ...day, start, end: new Date('2026-12-07T09:00:00Z') }),
    ).toBe(true);
  });

  it('refuses a visit that starts before or runs past the block', () => {
    const early = new Date('2026-12-07T06:45:00Z'); // 08:45 in Cairo
    expect(
      insideHours({
        ...day,
        start: early,
        end: new Date('2026-12-07T07:15:00Z'),
      }),
    ).toBe(false);
    const late = new Date('2026-12-07T08:45:00Z'); // 10:45, ends 11:15
    expect(
      insideHours({
        ...day,
        start: late,
        end: new Date('2026-12-07T09:15:00Z'),
      }),
    ).toBe(false);
  });

  it('refuses a day without working hours', () => {
    const start = new Date('2026-12-07T08:00:00Z');
    expect(
      insideHours({
        ...day,
        blocks: [],
        start,
        end: new Date('2026-12-07T08:30:00Z'),
      }),
    ).toBe(false);
  });
});

// Egypt's summer time: on Friday 2027-04-30 the clock jumps 00:00 -> 01:00 (that hour never happens);
// on Thursday 2027-10-28 it goes back at 24:00 -> 23:00 (23:00-24:00 happens twice).
describe('Egypt summer-time switch days', () => {
  const cairo = { ...base, timezone: 'Africa/Cairo', now: new Date('2027-01-01T00:00:00Z') };

  it('the spring day is 23 hours long and the autumn day 25', () => {
    const hours = (d: string) => {
      const { from, to } = dayRange(d, 'Africa/Cairo');
      return (to.getTime() - from.getTime()) / 3_600_000;
    };
    expect(hours('2027-04-30')).toBe(23);
    expect(hours('2027-10-28')).toBe(25);
  });

  it('daytime hours use the new offset right after each switch', () => {
    // 09:00 is UTC+3 on the spring day (06:00Z) and UTC+2 the day after the autumn switch (07:00Z).
    expect(freeSlots({ ...cairo, date: '2027-04-30' })[0]).toBe('2027-04-30T06:00:00.000Z');
    expect(freeSlots({ ...cairo, date: '2027-10-29' })[0]).toBe('2027-10-29T07:00:00.000Z');
  });

  it('offers no slot in the hour that does not exist', () => {
    // A block from midnight: 00:00-01:00 is skipped, so only 01:00 and 01:30 (UTC+3) remain.
    const slots = freeSlots({
      ...cairo,
      date: '2027-04-30',
      blocks: [{ startTime: '00:00', endTime: '02:00' }],
    });
    expect(slots).toEqual(['2027-04-29T22:00:00.000Z', '2027-04-29T22:30:00.000Z']);
  });

  it('counts the repeated hour as real time, with every slot a different instant', () => {
    // 22:00-23:59 on the wall clock is 2h59m of real time that night: 5 whole 30-minute slots.
    const slots = freeSlots({
      ...cairo,
      date: '2027-10-28',
      blocks: [{ startTime: '22:00', endTime: '23:59' }],
    });
    expect(new Set(slots).size).toBe(slots.length); // no instant twice
    expect(slots[0]).toBe('2027-10-28T19:00:00.000Z'); // 22:00 at UTC+3
    expect(slots.length).toBe(5);
    expect(localDate(new Date(slots.at(-1)!), 'Africa/Cairo')).toBe('2027-10-28');
  });

  it('keeps a visit inside working hours on both switch days', () => {
    for (const date of ['2027-04-30', '2027-10-28']) {
      const [first] = freeSlots({ ...cairo, date });
      const start = new Date(first);
      expect(
        insideHours({
          date,
          timezone: 'Africa/Cairo',
          blocks: base.blocks,
          start,
          end: new Date(start.getTime() + 30 * 60_000),
        }),
      ).toBe(true);
    }
  });
});
