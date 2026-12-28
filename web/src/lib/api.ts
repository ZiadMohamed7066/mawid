import type { Dict } from "@/i18n";

// Calls the NestJS API through Next's /api proxy (see next.config.ts).
// The browser sends the login cookie automatically because it is the same origin.

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Nest errors look like { message: "..." } or { message: ["field: problem", ...] }
    const message = Array.isArray(data?.message) ? data.message.join(" · ") : (data?.message ?? res.statusText);
    throw new ApiError(res.status, message);
  }
  return data as T;
}

/**
 * The error to show the user, in the page's language (the API's own messages are English, for developers).
 * Picked by HTTP status; `special` gives better words where the page knows what a status means there.
 */
export function errorText(error: unknown, t: Dict, special: Partial<Record<number, string>> = {}) {
  const status = error instanceof ApiError ? error.status : 0;
  return special[status] ?? t.errors[String(status) as keyof Dict["errors"]] ?? t.errors.other;
}

// Shapes returned by the API (they match the `select` blocks in the backend services).
export type Role = "OWNER" | "ADMIN" | "STAFF";
export type Status = "BOOKED" | "CONFIRMED" | "DONE" | "NO_SHOW" | "CANCELLED";

/** Which status may follow which: the same table as the API (NEXT_STATUS in appointments.schemas.ts). */
export const NEXT_STATUS: Record<Status, readonly Status[]> = {
  BOOKED: ["CONFIRMED", "DONE", "NO_SHOW", "CANCELLED"],
  CONFIRMED: ["BOOKED", "DONE", "NO_SHOW", "CANCELLED"],
  DONE: ["CONFIRMED", "NO_SHOW"],
  NO_SHOW: ["CONFIRMED", "DONE"],
  CANCELLED: ["BOOKED"],
};
export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  tenant: { id: string; name: string; slug: string; timezone: string };
};
export type Service = { id: string; nameAr: string; nameEn: string; durationMin: number; price: number };
export type WorkingBlock = { weekday: number; startTime: string; endTime: string };
export type TimeOff = { id: string; startsAt: string; endsAt: string; reason: string | null };
export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: Role;
  workingHours: WorkingBlock[];
  timeOff: TimeOff[]; // only what hasn't ended yet
};
export type Appointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: Status;
  patient: { name: string; phone: string };
  service: { nameAr: string; nameEn: string };
  staff: { id: string; name: string };
};
/** A live calendar message from GET /appointments/events. */
export type AppointmentChange = {
  type: "booked" | "updated";
  appointment: Appointment;
  byPatient?: boolean; // the patient changed it from their email link
};
/** The patient's own appointment, on the page opened from their email link. */
export type PatientAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: Status;
  patient: { name: string };
  service: { id: string; nameAr: string; nameEn: string };
  staff: { id: string; name: string };
  tenant: { name: string; slug: string; timezone: string };
};
