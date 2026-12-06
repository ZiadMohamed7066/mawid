import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import { AuthForm } from "../AuthForm";

export async function generateMetadata({ params }: PageProps<"/[lang]/login">): Promise<Metadata> {
  const t = dictionaryFor((await params).lang);
  return { title: t.auth.loginTitle };
}

export default async function LoginPage({ params }: PageProps<"/[lang]/login">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AuthForm mode="login" lang={lang} t={getDictionary(lang)} />;
}
