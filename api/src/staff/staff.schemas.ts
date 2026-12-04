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
