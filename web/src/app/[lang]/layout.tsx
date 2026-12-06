import "@fontsource-variable/cairo"; // font files ship inside node_modules, so it works offline
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { dictionaryFor, getDictionary, hasLocale } from "@/i18n";
import "../globals.css";
import { LangSwitch } from "./LangSwitch";

// Every page has its own title in its language, so screen-reader users (who hear the title first) and
// people with many tabs open know where they are: "Log in · Mawid", "تسجيل الدخول · موعد".
export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const t = dictionaryFor((await params).lang);
  return {
    title: { template: `%s · ${t.appName}`, default: `${t.appName} · ${t.home.title}` },
    description: t.home.subtitle,
  };
}

// The two languages: /ar/... and /en/...
export function generateStaticParams() {
  return [{ lang: "ar" }, { lang: "en" }];
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDictionary(lang);

  return (
    // dir="rtl" flips the whole layout for Arabic.
    // suppressHydrationWarning: browser extensions (Katalon, Grammarly...) add attributes to <html>;
    // this ignores attribute differences on this one tag only, not inside the page.
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full bg-slate-50 font-sans text-slate-900">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
            <Link href={`/${lang}`} className="text-2xl font-bold text-teal-700">
              {t.appName}
            </Link>
            <LangSwitch lang={lang} />
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
