import { z } from 'zod';

// ?date=2026-12-07 (one day) or ?date=2026-12-05&days=7 (a week view starting that day)
export const dayQuerySchema = z.object({
  date: z.iso.date(),
  days: z.coerce.number().int().min(1).max(7).default(1),
});
export type DayQuery = z.infer<typeof dayQuerySchema>;

// Move an appointment: the new day and start time, as the clinic's clock shows them.
export const moveSchema = z.object({
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 09:00'),
});
export type MoveInput = z.infer<typeof moveSchema>;

export const statusSchema = z.object({
  status: z.enum(['BOOKED', 'CONFIRMED', 'DONE', 'NO_SHOW', 'CANCELLED']),
});
export type StatusInput = z.infer<typeof statusSchema>;
type Status = StatusInput['status'];

/**
 * Which status may follow which. DONE <-> NO_SHOW and back to CONFIRMED fix a mis-click;
 * a cancelled visit can only be restored to BOOKED (and only if it is upcoming and its time is still free).
 * Setting the same status again is always allowed (no change).
 */
export const NEXT_STATUS: Record<Status, readonly Status[]> = {
  BOOKED: ['CONFIRMED', 'DONE', 'NO_SHOW', 'CANCELLED'],
  CONFIRMED: ['BOOKED', 'DONE', 'NO_SHOW', 'CANCELLED'],
  DONE: ['CONFIRMED', 'NO_SHOW'],
  NO_SHOW: ['CONFIRMED', 'DONE'],
  CANCELLED: ['BOOKED'],
};

export function canChangeStatus(from: Status, to: Status) {
  return from === to || NEXT_STATUS[from].includes(to);
}

export const slotsQuerySchema = z.object({
  serviceId: z.string().min(1),
  staffId: z.string().min(1),
  date: z.iso.date(),
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

export const bookSchema = z.object({
  serviceId: z.string().min(1),
  staffId: z.string().min(1),
  startsAt: z.iso.datetime(), // one of the slots returned by /slots
  patient: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{7,20}$/, 'Enter a valid phone number'),
    email: z.email().trim().toLowerCase().optional(),
  }),
});
export type BookInput = z.infer<typeof bookSchema>;
