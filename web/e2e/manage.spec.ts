import { expect, test } from "@playwright/test";
import { bookViaApi, cairoDate, dict, expectAccessible, LANGS, managePath, newClinic } from "./helpers";

for (const lang of LANGS) {
  const t = dict[lang];

  test(`a patient moves, then cancels, their visit from the email link (${lang})`, async ({ page, request }) => {
    const clinic = await newClinic(request);
    const visit = await bookViaApi(request, clinic, cairoDate(3));
    await page.goto(managePath(lang, visit.id));
    await expect(page.getByRole("heading", { name: t.manage.title })).toBeVisible();
    await expectAccessible(page);

    // Move it to another free time.
    await page.getByRole("button", { name: t.manage.changeTime }).click();
    await page.getByLabel(t.booking.chooseDate).fill(cairoDate(4));
    await page.getByRole("group", { name: t.manage.pickTime }).getByRole("button").nth(2).click();
    await page.getByRole("button", { name: new RegExp(t.manage.moveTo) }).click();
    await expect(page.getByRole("status")).toContainText(t.manage.moved);

    // Cancel it: asks first, then it's done for good.
    await page.getByRole("button", { name: t.manage.cancel }).click();
    await expect(page.getByText(t.manage.cancelSure)).toBeVisible();
    await page.getByRole("button", { name: t.manage.yesCancel }).click();
    await expect(page.getByRole("status")).toContainText(t.manage.cancelled);
    await expectAccessible(page);
  });

  test(`a wrong link shows a clear message, not someone's visit (${lang})`, async ({ page, request }) => {
    const clinic = await newClinic(request);
    const visit = await bookViaApi(request, clinic, cairoDate(3));
    await page.goto(`/${lang}/manage/${visit.id}/not-the-right-token`);
    await expect(page.getByText(t.manage.invalid)).toBeVisible();
    await expect(page.getByText("Layla Hassan")).toHaveCount(0);
  });
}
