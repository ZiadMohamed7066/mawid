import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import { BookingForm } from "./BookingForm";

// "Book an appointment · Nile Dental Clinic". The name comes from the API (server to server, same as the
// /api proxy in next.config.ts); if that fails the title just leaves it out.
export async function generateMetadata({ params }: PageProps<"/[lang]/c/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  const title = dictionaryFor(lang).booking.title;
  const api = process.env.API_URL ?? "http://127.0.0.1:3001";
  const clinic = await fetch(`${api}/public/${encodeURIComponent(slug)}`)
    .then((res) => (res.ok ? (res.json() as Promise<{ name: string }>) : null))
    .catch(() => null);
  return { title: clinic ? `${title} · ${clinic.name}` : title };
}

// The public page patients use: /ar/c/<clinic-slug>
export default async function BookingPage({ params }: PageProps<"/[lang]/c/[slug]">) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  return <BookingForm slug={slug} lang={lang} t={getDictionary(lang)} />;
}
