"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Dict } from "@/i18n";
import { api, errorText } from "@/lib/api";

type DemoClinic = { key: string; name: string; timezone: string };

/**
 * One-click demo logins under the login form. Shows nothing unless the API runs in demo mode:
 * the API is the only place that decides (GET /demo/clinics is a 404 otherwise).
 */
export function DemoClinics({ lang, t }: { lang: string; t: Dict }) {
  const router = useRouter();
  const [clinics, setClinics] = useState<DemoClinic[]>([]);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<DemoClinic[]>("/demo/clinics")
      .then(setClinics)
      .catch(() => setClinics([])); // not the demo server: no section
  }, []);

  if (clinics.length === 0) return null;

  async function open(clinic: DemoClinic) {
    setOpening(clinic.key);
    setError("");
    try {
      await api("/demo/login", { method: "POST", body: { clinic: clinic.key } });
      router.push(`/${lang}/dashboard`);
    } catch (err) {
      setError(errorText(err, t));
      setOpening("");
    }
  }

  const city = (zone: string) => t.timezones[zone as keyof Dict["timezones"]] ?? zone;
  return (
    <section aria-labelledby="demo-title" className="card mx-auto mt-6 max-w-md space-y-3">
      <h2 id="demo-title" className="text-lg font-bold">
        {t.demo.title}
      </h2>
      <p className="text-sm text-slate-600">{t.demo.intro}</p>
      <ul className="space-y-2">
        {clinics.map((clinic) => (
          <li key={clinic.key}>
            <button
              type="button"
              className="btn-light w-full text-start"
              disabled={opening !== ""}
              onClick={() => open(clinic)}
            >
              <span className="block font-semibold">
                {opening === clinic.key ? t.demo.opening : t.demo.open.replace("{city}", city(clinic.timezone))}
              </span>
              <span className="block text-sm text-slate-600" dir="ltr">
                {clinic.name}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
