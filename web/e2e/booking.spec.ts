import { expect, test } from "@playwright/test";
import { cairoDate, dict, expectAccessible, LANGS, newClinic } from "./helpers";

for (const lang of LANGS) {
  const t = dict[lang];

  test(`a patient books a visit (${lang})`, async ({ page, request }) => {
    const clinic = await newClinic(request);
    await page.goto(`/${lang}/c/${clinic.slug}`);
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(page.getByRole("heading", { name: new RegExp(t.booking.title) })).toBeVisible();

    await page.getByLabel(t.booking.chooseDate).fill(cairoDate(2));
    const times = page.getByRole("group", { name: t.booking.chooseTime }).getByRole("button");
    await expect(times).toHaveCount(16); // 09:00-17:00, every 30 minutes
    await times.first().click();
    await expect(times.first()).toHaveAttribute("aria-pressed", "true");
    await expectAccessible(page);

    await page.getByLabel(t.booking.yourName).fill("Layla Hassan");
    await page.getByLabel(t.booking.phone).fill("+201001234567");
    await page.getByRole("button", { name: t.booking.confirm }).click();
    await expect(page.getByText(t.booking.success)).toBeVisible();
    await expectAccessible(page);

    // The booked time is gone for the next patient.
    await page.getByRole("button", { name: t.booking.bookAnother }).click();
    await page.getByLabel(t.booking.chooseDate).fill(cairoDate(2));
    await expect(times).toHaveCount(15);
  });

  test(`a refused phone number is announced on its field (${lang})`, async ({ page, request }) => {
    const clinic = await newClinic(request);
    await page.goto(`/${lang}/c/${clinic.slug}`);
    await page.getByLabel(t.booking.chooseDate).fill(cairoDate(2));
    await page.getByRole("group", { name: t.booking.chooseTime }).getByRole("button").first().click();
    await page.getByLabel(t.booking.yourName).fill("Layla Hassan");
    await page.getByLabel(t.booking.phone).fill("abc");
    await page.getByRole("button", { name: t.booking.confirm }).click();
    await expect(page.locator("#booking-error")).toHaveAttribute("role", "alert");
    await expect(page.locator("#booking-error")).toBeVisible();
    await expect(page.getByLabel(t.booking.phone)).toHaveAttribute("aria-invalid", "true");
  });
}
