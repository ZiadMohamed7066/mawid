import { z } from 'zod';

export const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(200),
  role: z.enum(['ADMIN', 'STAFF']), // only one OWNER per clinic: the person who signed up
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 09:00');

// The full weekly schedule; saving replaces the old one.
export const workingHoursSchema = z.array(
  z
    .object({
      weekday: z.number().int().min(0).max(6),
      startTime: time,
      endTime: time,
    })
    .refine(
      (block) => block.startTime < block.endTime,
      'startTime must be before endTime',
    ),
);
export type WorkingHoursInput = z.infer<typeof workingHoursSchema>;

// A wall-clock moment in the clinic's timezone, as an <input type="datetime-local"> sends it.
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, 'Use YYYY-MM-DDTHH:mm');

// Time off: from..to on the clinic's clock. A whole day off is 00:00 to 00:00 the next day.
export const timeOffSchema = z
  .object({
    from: localDateTime,
    to: localDateTime,
    reason: z.string().trim().max(100).optional(),
  })
  .refine((off) => off.from < off.to, 'from must be before to');
export type TimeOffInput = z.infer<typeof timeOffSchema>;
