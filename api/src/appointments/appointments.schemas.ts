import { z } from 'zod';

export const dayQuerySchema = z.object({ date: z.iso.date() }); // ?date=2026-12-07

export const statusSchema = z.object({
  status: z.enum(['BOOKED', 'CONFIRMED', 'DONE', 'NO_SHOW', 'CANCELLED']),
});
export type StatusInput = z.infer<typeof statusSchema>;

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
