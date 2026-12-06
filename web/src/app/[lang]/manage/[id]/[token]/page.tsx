import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";
import { ManageBooking } from "./ManageBooking";

// The patient's "manage my booking" page, linked from every email: /ar/manage/<appointment>/<token>
export default async function ManagePage({ params }: PageProps<"/[lang]/manage/[id]/[token]">) {
  const { lang, id, token } = await params;
  if (!hasLocale(lang)) notFound();
  return <ManageBooking id={id} token={token} lang={lang} t={getDictionary(lang)} />;
}
