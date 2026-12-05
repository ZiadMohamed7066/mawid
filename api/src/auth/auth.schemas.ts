import { z } from 'zod';

export const TIMEZONES = [
  'Africa/Cairo',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Qatar',
] as const;

export const signupSchema = z.object({
  clinicName: z.string().trim().min(2).max(100),
  // Optional: without it, the link is made from the clinic name (see slugFrom in auth.service.ts).
  slug: z
    .string()
    .regex(/^[a-z0-9-]{3,40}$/, 'Use 3-40 lowercase letters, numbers or dashes')
    .optional(),
  timezone: z.enum(TIMEZONES),
  name: z.string().trim().min(2).max(100),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(200),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;
