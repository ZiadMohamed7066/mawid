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

/** Clinics whose patients read dates in the Hijri calendar too (Saudi Arabia, the UAE, Qatar). */
const HIJRI_ZONES = new Set(["Asia/Riyadh", "Asia/Dubai", "Asia/Qatar"]);

// Umm al-Qura, the official Hijri calendar in Saudi Arabia, built into Intl (no library).
const hijri = (lang: string, timeZone: string) =>
  new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-islamic-umalqura-nu-arab" : "en-u-ca-islamic-umalqura", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** "Rajab 19, 1448 AH" / "١٩ رجب ١٤٤٨ هـ" for a date string; "" where the clinic doesn't use Hijri. */
export const hijriDate = (date: string, clinicTimezone: string, lang: string) =>
  HIJRI_ZONES.has(clinicTimezone) ? hijri(lang, "UTC").format(utcDay(date)) : "";

/** The Hijri date of a UTC time, on the clinic's calendar day; "" where the clinic doesn't use Hijri. */
export const hijriInstant = (iso: string, clinicTimezone: string, lang: string) =>
  HIJRI_ZONES.has(clinicTimezone) ? hijri(lang, clinicTimezone).format(new Date(iso)) : "";

// Calendar math on "2026-12-07" strings. A date string has no time or timezone, so UTC arithmetic is exact here.
const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);

/** "2026-12-07" plus n days (n may be negative). */
export const addDays = (date: string, n: number) => {
  const day = utcDay(date);
  day.setUTCDate(day.getUTCDate() + n);
  return day.toISOString().slice(0, 10);
};

/** 0 = Sunday ... 6 = Saturday (the same numbers as working hours). */
export const weekdayOfDate = (date: string) => utcDay(date).getUTCDay();

/** The first day of the week that contains a date. firstDay: 6 = Saturday (default), 0 = Sunday, 1 = Monday. */
export const weekStart = (date: string, firstDay = 6) =>
  addDays(date, -((weekdayOfDate(date) - firstDay + 7) % 7));

/** "Sat 5" / "السبت ٥" for a date string. */
export const formatDay = (date: string, lang: string) =>
  new Intl.DateTimeFormat(intlLocale(lang), { timeZone: "UTC", weekday: "short", day: "numeric" }).format(
    utcDay(date),
  );

/** "Saturday 12 December" / "السبت ١٢ ديسمبر" for a date string. */
export const formatDate = (date: string, lang: string) =>
  new Intl.DateTimeFormat(intlLocale(lang), { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(
    utcDay(date),
  );

/** Minutes since midnight of a UTC time, on the clinic's clock (10:15 there -> 615). */
export const minutesIn = (iso: string, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
};

/** 615 -> "10:15" (the format the API takes). */
export const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "10:00" / "١٠:٠٠" for a whole hour, for the week grid's time labels. */
export const formatHour = (hour: number, lang: string) => {
  const two = new Intl.NumberFormat(intlLocale(lang), { minimumIntegerDigits: 2 });
  return `${two.format(hour)}:${two.format(0)}`;
};
