import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import { ManageBooking } from "./ManageBooking";

// The patient's "manage my booking" page, linked from every email: /ar/manage/<appointment>/<token>
export async function generateMetadata({ params }: PageProps<"/[lang]/manage/[id]/[token]">): Promise<Metadata> {
  const t = dictionaryFor((await params).lang);
  return { title: t.manage.title };
}

export default async function ManagePage({ params }: PageProps<"/[lang]/manage/[id]/[token]">) {
  const { lang, id, token } = await params;
  if (!hasLocale(lang)) notFound();
  return <ManageBooking id={id} token={token} lang={lang} t={getDictionary(lang)} />;
}
