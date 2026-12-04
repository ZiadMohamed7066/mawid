import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";
import { BookingForm } from "./BookingForm";

// The public page patients use: /ar/c/<clinic-slug>
export default async function BookingPage({ params }: PageProps<"/[lang]/c/[slug]">) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  return <BookingForm slug={slug} lang={lang} t={getDictionary(lang)} />;
}
