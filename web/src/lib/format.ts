// Date and money formatting with the browser's built-in Intl API (no library needed).

const intlLocale = (lang: string) => (lang === "ar" ? "ar-EG" : "en-GB");

/** "09:30" (or "٠٩:٣٠" in Arabic) for a UTC time, shown in the clinic's timezone. */
export const formatTime = (iso: string, timezone: string, lang: string) =>
  new Intl.DateTimeFormat(intlLocale(lang), { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

/** "Monday 7 December, 09:30" in the clinic's timezone. */
export const formatDateTime = (iso: string, timezone: string, lang: string) =>
  new Intl.DateTimeFormat(intlLocale(lang), {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

/** The date of a UTC time as "2026-12-07" in the clinic's timezone ("en-CA" happens to format as YYYY-MM-DD). */
export const dateIn = (iso: string, timezone: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: timezone });

/** Today's date as "2026-12-07" in the clinic's timezone. */
export const todayIn = (timezone: string) => dateIn(new Date().toISOString(), timezone);

const CURRENCY: Record<string, string> = {
  "Africa/Cairo": "EGP",
  "Asia/Riyadh": "SAR",
  "Asia/Dubai": "AED",
  "Asia/Qatar": "QAR",
};

/** "300 EGP" / "٣٠٠ ج.م.‏" — the currency follows the clinic's city. */
export const formatPrice = (amount: number, timezone: string, lang: string) =>
  new Intl.NumberFormat(intlLocale(lang), {
    style: "currency",
    currency: CURRENCY[timezone] ?? "EGP",
    maximumFractionDigits: 0,
  }).format(amount);
