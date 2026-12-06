"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Links to the same page in the other language: /ar/dashboard <-> /en/dashboard. */
export function LangSwitch({ lang }: { lang: string }) {
  const other = lang === "ar" ? "en" : "ar";
  const href = usePathname().replace(/^\/(ar|en)/, `/${other}`);
  return (
    <Link href={href} lang={other} hrefLang={other} className="btn-light text-sm">
      {other === "ar" ? "العربية" : "English"}
    </Link>
  );
}
