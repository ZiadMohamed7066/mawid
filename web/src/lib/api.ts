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

/** The error text to show the user. */
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Shapes returned by the API (they match the `select` blocks in the backend services).
export type Role = "OWNER" | "ADMIN" | "STAFF";
export type Status = "BOOKED" | "CONFIRMED" | "DONE" | "NO_SHOW" | "CANCELLED";
export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  tenant: { id: string; name: string; slug: string; timezone: string };
};
export type Service = { id: string; nameAr: string; nameEn: string; durationMin: number; price: number };
export type WorkingBlock = { weekday: number; startTime: string; endTime: string };
export type StaffMember = { id: string; name: string; email: string; role: Role; workingHours: WorkingBlock[] };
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
export type AppointmentChange = { type: "booked" | "updated"; appointment: Appointment };
