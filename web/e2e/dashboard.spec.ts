import { expect, test } from "@playwright/test";
import { bookViaApi, cairoDate, dict, expectAccessible, LANGS, newClinic } from "./helpers";

for (const lang of LANGS) {
  const t = dict[lang];
  const d = t.dashboard;

  test(`the clinic moves a visit with the keyboard only (${lang})`, async ({ page, request }) => {
    const clinic = await newClinic(request);
    const date = cairoDate(3);
    const visit = await bookViaApi(request, clinic, date, 4); // 11:00

    await page.goto(`/${lang}/login`);
    await page.getByLabel(t.auth.email).fill(clinic.email);
    await page.getByLabel(t.auth.password).fill(clinic.password);
    await page.getByRole("button", { name: t.auth.submitLogin }).click();
    await expect(page.getByRole("tab", { name: d.appointments })).toHaveAttribute("aria-selected", "true");
    await expectAccessible(page);

    await page.getByLabel(d.date).fill(date);
    await page.getByRole("button", { name: d.weekView }).click();
    const card = page.getByRole("button", { name: /Layla Hassan/ });
    await card.focus();
    await page.keyboard.press("ArrowDown"); // 15 minutes later
    await page.keyboard.press("Enter"); // save
    await expect(card).toBeFocused();

    // The API has the new time: 11:15 on the clinic's clock.
    await expect
      .poll(async () => {
        const day = await (await request.get("/api/appointments", { params: { date } })).json();
        return day.find((a: { id: string }) => a.id === visit.id)?.startsAt;
      })
      .toBe(new Date(Date.parse(visit.startsAt) + 15 * 60_000).toISOString());
    await expectAccessible(page);
  });
}
