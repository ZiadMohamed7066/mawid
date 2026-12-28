import { expect, test, type Page } from "@playwright/test";
import { dict, expectAccessible, LANGS } from "./helpers";

// Gulf touches, on the demo clinics (needs DEMO_MODE=true, like demo.spec.ts): Hijri dates next to Gregorian
// ones for Gulf clinics, prices in the clinic's currency, and a one-tap WhatsApp reminder for staff.

/** Today in Riyadh, or the next Sunday-to-Thursday day if today is the weekend, as "2026-12-28". */
function riyadhWorkingDay() {
  for (let ahead = 0; ; ahead++) {
    const day = new Date(Date.now() + ahead * 86_400_000);
    const weekday = day.toLocaleDateString("en-US", { timeZone: "Asia/Riyadh", weekday: "short" });
    if (!["Fri", "Sat"].includes(weekday)) return day.toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  }
}

/** Opens a demo clinic's dashboard through the one-click demo login. */
async function openDemo(page: Page, lang: "ar" | "en", clinic: "riyadh" | "cairo") {
  const res = await page.request.post("/api/demo/login", { data: { clinic } });
  expect(res.ok()).toBe(true);
  await page.goto(`/${lang}/dashboard`);
}

for (const lang of LANGS) {
  const t = dict[lang];
  const hijriYear = lang === "ar" ? /[١٢][٤٥][٠-٩]{2} هـ/ : /1[45]\d\d AH/;

  test(`a Gulf clinic sees Hijri dates, SAR prices and WhatsApp reminders (${lang})`, async ({ page }) => {
    await openDemo(page, lang, "riyadh");

    // The Hijri date sits under the date field and is read with it.
    const dateField = page.getByLabel(t.dashboard.date, { exact: true });
    await expect(page.locator("#date-hijri")).toHaveText(hijriYear);
    await expect(dateField).toHaveAttribute("aria-describedby", "date-hijri");

    // A working day in Riyadh (Sunday to Thursday), so the demo has visits to show.
    await dateField.fill(riyadhWorkingDay());
    const whatsapp = page.getByRole("link", { name: new RegExp(t.dashboard.whatsapp) }).first();
    await expect(whatsapp).toBeVisible();
    const href = new URL((await whatsapp.getAttribute("href"))!);
    expect(href.origin + href.pathname).toMatch(/^https:\/\/wa\.me\/9665\d{8}$/);
    expect(href.searchParams.get("text")).toContain("Riyadh Smile Dental");
    await expect(whatsapp).toHaveAttribute("target", "_blank");
    await expectAccessible(page);

    // Prices are in Saudi riyals.
    await page.getByRole("tab", { name: t.dashboard.services }).click();
    await expect(page.getByText(lang === "ar" ? /ر\.س/ : /SAR/).first()).toBeVisible();
  });

  test(`an Egyptian clinic keeps Gregorian dates only (${lang})`, async ({ page }) => {
    await openDemo(page, lang, "cairo");
    await expect(page.getByLabel(t.dashboard.date, { exact: true })).toBeVisible();
    await expect(page.locator("#date-hijri")).toHaveCount(0);
  });
}
