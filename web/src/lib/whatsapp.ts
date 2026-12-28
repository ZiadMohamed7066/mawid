// One-tap WhatsApp messages from the dashboard: a wa.me link opens WhatsApp with the patient's chat and a
// ready message, and the staff member presses send. Free: no WhatsApp Business API, nothing sent by the server.

/** Country calling code for numbers typed in local form ("010…", "05…"), by the clinic's city. */
const COUNTRY_CODE: Record<string, string> = {
  "Africa/Cairo": "20",
  "Asia/Riyadh": "966",
  "Asia/Dubai": "971",
  "Asia/Qatar": "974",
};

/** The number as wa.me wants it: digits only, with the country code ("+20 10 1234 5678" -> "201012345678"). */
export function whatsappNumber(phone: string, clinicTimezone: string) {
  const digits = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2); // 00966... is the international form too
  const code = COUNTRY_CODE[clinicTimezone] ?? "";
  return code + digits.replace(/^0/, ""); // a local number: drop the trunk 0, add the country code
}

/** https://wa.me/201012345678?text=... */
export const whatsappUrl = (phone: string, clinicTimezone: string, text: string) =>
  `https://wa.me/${whatsappNumber(phone, clinicTimezone)}?text=${encodeURIComponent(text)}`;
