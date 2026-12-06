import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import { AuthForm } from "../AuthForm";

export async function generateMetadata({ params }: PageProps<"/[lang]/signup">): Promise<Metadata> {
  const t = dictionaryFor((await params).lang);
  return { title: t.auth.signupTitle };
}

export default async function SignupPage({ params }: PageProps<"/[lang]/signup">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AuthForm mode="signup" lang={lang} t={getDictionary(lang)} />;
}
