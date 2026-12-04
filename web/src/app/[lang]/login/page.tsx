import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";
import { AuthForm } from "../AuthForm";

export default async function LoginPage({ params }: PageProps<"/[lang]/login">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AuthForm mode="login" lang={lang} t={getDictionary(lang)} />;
}
