import { expect, test } from "@playwright/test";
import { dict, expectAccessible, LANGS } from "./helpers";

// The live demo: a visitor opens a demo clinic from the login page with one click, no sign-up.
// Needs the API in demo mode (DEMO_MODE=true, set in playwright.config.ts and the local test stack).
for (const lang of LANGS) {
  const t = dict[lang];

  test(`a visitor opens the Riyadh demo clinic with one click (${lang})`, async ({ page }) => {
    await page.goto(`/${lang}/login`);
    const demo = page.getByRole("region", { name: t.demo.title });
    await expect(demo).toBeVisible();
    await expectAccessible(page);

    const city = t.timezones["Asia/Riyadh"];
    await demo.getByRole("button", { name: t.demo.open.replace("{city}", city) }).click();

    await expect(page).toHaveURL(new RegExp(`/${lang}/dashboard`));
    await expect(page.getByText("Riyadh Smile Dental").first()).toBeVisible();
    await expectAccessible(page);
  });
}
