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
