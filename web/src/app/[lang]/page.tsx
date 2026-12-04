import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n";

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = getDictionary(lang).home;

  return (
    <section className="py-16 text-center">
      <h1 className="text-4xl font-bold">{t.title}</h1>
      <p className="mx-auto mt-4 max-w-xl text-lg text-slate-600">{t.subtitle}</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href={`/${lang}/signup`} className="btn">
          {t.signup}
        </Link>
        <Link href={`/${lang}/login`} className="btn-light">
          {t.login}
        </Link>
      </div>
    </section>
  );
}
