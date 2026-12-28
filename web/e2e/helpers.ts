import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import ar from "../src/dictionaries/ar.json" with { type: "json" };
import en from "../src/dictionaries/en.json" with { type: "json" };

export const dict = { ar, en } as const;
export type Lang = keyof typeof dict;
export const LANGS: Lang[] = ["ar", "en"];

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A date N days ahead on the clinic's clock (Cairo), as "2026-12-31". */
export function cairoDate(daysAhead: number) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
}

/**
 * A new clinic through the API (same /api proxy the browser uses), open every day 09:00-17:00 with one
 * 30-minute service. `api` keeps the owner's login cookie.
 */
export async function newClinic(api: APIRequestContext) {
  const id = unique();
  const slug = `e2e-${id}`;
  const email = `owner-${id}@test.local`;
  const password = "password123";
  const signup = await api.post("/api/auth/signup", {
    data: { clinicName: `E2E Clinic ${id}`, slug, timezone: "Africa/Cairo", name: "Dr E2E", email, password },
  });
  expect(signup.status()).toBe(201);
  const me = await (await api.get("/api/auth/me")).json();
  const service = await (
    await api.post("/api/services", { data: { nameAr: "كشف", nameEn: "Checkup", durationMin: 30, price: 300 } })
  ).json();
  const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startTime: "09:00", endTime: "17:00" }));
  expect((await api.put(`/api/staff/${me.id}/working-hours`, { data: everyDay })).ok()).toBe(true);
  return { slug, email, password, staffId: me.id as string, serviceId: service.id as string };
}

/** Books the first free slot of a day through the public API; returns the appointment. */
export async function bookViaApi(
  api: APIRequestContext,
  clinic: Awaited<ReturnType<typeof newClinic>>,
  date: string,
  index = 0,
) {
  const slots = await (
    await api.get(`/api/public/${clinic.slug}/slots`, {
      params: { serviceId: clinic.serviceId, staffId: clinic.staffId, date },
    })
  ).json();
  const res = await api.post(`/api/public/${clinic.slug}/book`, {
    data: {
      serviceId: clinic.serviceId,
      staffId: clinic.staffId,
      startsAt: slots[index],
      patient: { name: "Layla Hassan", phone: `+2010${String(Date.now()).slice(-8)}` },
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; startsAt: string };
}

/** The patient's manage link, made like the API does (HMAC with MANAGE_SECRET from the env or api/.env). */
export function managePath(lang: Lang, appointmentId: string) {
  const secret = process.env.MANAGE_SECRET ?? readFileSync("../api/.env", "utf8").match(/^MANAGE_SECRET=(.*)$/m)?.[1];
  if (!secret) throw new Error("MANAGE_SECRET not found");
  const token = createHmac("sha256", secret.trim()).update(`manage:${appointmentId}`).digest("base64url");
  return `/${lang}/manage/${appointmentId}/${token}`;
}

/** WCAG 2.2 AA check of the page as it is now: no serious or critical problems allowed. */
export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`)).toEqual([]);
}
