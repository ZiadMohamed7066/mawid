import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import { Dashboard } from "./Dashboard";

export async function generateMetadata({ params }: PageProps<"/[lang]/dashboard">): Promise<Metadata> {
  const t = dictionaryFor((await params).lang);
  return { title: t.dashboard.title };
}

export default async function DashboardPage({ params }: PageProps<"/[lang]/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Dashboard lang={lang} t={getDictionary(lang)} />;
}
