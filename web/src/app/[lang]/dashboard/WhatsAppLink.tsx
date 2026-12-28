import type { Dict } from "@/i18n";
import type { Appointment } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { whatsappUrl } from "@/lib/whatsapp";

/** Opens WhatsApp with a ready reminder for this visit; the staff member checks it and presses send. */
export function WhatsAppLink(props: { appointment: Appointment; clinicName: string; timezone: string; lang: string; t: Dict }) {
  const { appointment: a, clinicName, timezone, lang, t } = props;
  const d = t.dashboard;
  const text = d.whatsappText
    .replace("{name}", a.patient.name)
    .replace("{service}", lang === "ar" ? a.service.nameAr : a.service.nameEn)
    .replace("{clinic}", clinicName)
    .replace("{when}", formatDateTime(a.startsAt, timezone, lang));
  return (
    <a
      href={whatsappUrl(a.patient.phone, timezone, text)}
      target="_blank"
      rel="noopener noreferrer"
      // The name includes the visible word "WhatsApp", so voice users can say what they see (WCAG 2.5.3).
      aria-label={d.whatsappLabel.replace("{name}", a.patient.name)}
      className="inline-flex items-center gap-1 rounded text-sm font-semibold text-teal-700 underline-offset-2 hover:underline"
    >
      {d.whatsapp}
    </a>
  );
}
