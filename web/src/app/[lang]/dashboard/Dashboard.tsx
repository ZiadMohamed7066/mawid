"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent } from "react";
import type { Dict } from "@/i18n";
import { api, type Me } from "@/lib/api";
import { AppointmentsTab } from "./AppointmentsTab";
import { ServicesTab } from "./ServicesTab";
import { StaffTab } from "./StaffTab";

const TABS = ["appointments", "services", "staff"] as const;

export function Dashboard({ lang, t }: { lang: string; t: Dict }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("appointments");
  const d = t.dashboard;

  useEffect(() => {
    // Not logged in (401) -> go to the login page.
    api<Me>("/auth/me")
      .then(setMe)
      .catch(() => router.replace(`/${lang}/login`));
  }, [lang, router]);

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    router.push(`/${lang}`);
  }

  function moveBetweenTabs(event: KeyboardEvent<HTMLDivElement>) {
    const next = lang === "ar" ? "ArrowLeft" : "ArrowRight";
    const prev = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    const i = TABS.indexOf(tab);
    const to = { [next]: i + 1, [prev]: i - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const name = TABS[(to + TABS.length) % TABS.length]; // wraps around at both ends
    setTab(name);
    document.getElementById(`tab-${name}`)?.focus();
  }

  if (!me) return <p>{d.loading}</p>;
  const props = { me, lang, t };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{me.tenant.name}</h1>
          <p className="text-slate-600">
            {me.name} · {t.roles[me.role]}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={`/${lang}/c/${me.tenant.slug}`} target="_blank" className="btn-light">
            {d.bookingPage}
          </Link>
          <button onClick={logout} className="btn-light">
            {d.logout}
          </button>
        </div>
      </div>

      {/* Tabs (WAI-ARIA tabs pattern): screen readers hear "tab, selected, 1 of 3". Only the open tab is in the
          Tab order; the arrow keys move between tabs (following the reading direction), Home/End jump. */}
      <div role="tablist" className="flex gap-2 border-b border-slate-200" onKeyDown={moveBetweenTabs}>
        {TABS.map((name) => (
          <button
            key={name}
            id={`tab-${name}`}
            role="tab"
            aria-selected={tab === name}
            aria-controls="tab-panel"
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            className={`-mb-px border-b-2 px-4 py-2 font-semibold ${
              tab === name ? "border-teal-700 text-teal-700" : "border-transparent text-slate-600"
            }`}
          >
            {d[name]}
          </button>
        ))}
      </div>

      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "appointments" && <AppointmentsTab {...props} />}
        {tab === "services" && <ServicesTab {...props} />}
        {tab === "staff" && <StaffTab {...props} />}
      </div>
    </div>
  );
}
