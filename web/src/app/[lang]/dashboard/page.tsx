import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";
import { Dashboard } from "./Dashboard";

export default async function DashboardPage({ params }: PageProps<"/[lang]/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <Dashboard lang={lang} t={getDictionary(lang)} />;
}
