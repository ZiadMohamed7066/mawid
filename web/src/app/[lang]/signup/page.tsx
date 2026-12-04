import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";
import { AuthForm } from "../AuthForm";

export default async function SignupPage({ params }: PageProps<"/[lang]/signup">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AuthForm mode="signup" lang={lang} t={getDictionary(lang)} />;
}
