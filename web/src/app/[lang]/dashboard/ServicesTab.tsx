"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Me, type Service } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { Field } from "../Field";

export function ServicesTab({ me, lang, t }: { me: Me; lang: string; t: Dict }) {
  const [services, setServices] = useState<Service[] | null>(null);
  const [error, setError] = useState("");
  const canManage = me.role !== "STAFF";
  const d = t.dashboard;

  const load = useCallback(
    () =>
      api<Service[]>("/services")
        .then(setServices)
        .catch((err) => setError(errorText(err, t))),
    [t], // t only changes with the language (a new page)
  );
  useEffect(() => {
    load();
  }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await api("/services", {
        method: "POST",
        body: {
          nameAr: data.get("nameAr"),
          nameEn: data.get("nameEn"),
          durationMin: Number(data.get("durationMin")),
          price: Number(data.get("price")),
        },
      });
      form.reset();
      setError("");
      load();
    } catch (err) {
      setError(errorText(err, t));
    }
  }

  async function remove(id: string) {
    try {
      await api(`/services/${id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(errorText(err, t));
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="error" role="alert">{error}</p>}

      <div className="card space-y-2">
        {services === null && <p>{d.loading}</p>}
        {services?.length === 0 && <p className="text-slate-500">{d.noServices}</p>}
        {services?.map((s) => (
          <div key={s.id} className="flex items-center justify-between border-b border-slate-100 py-2 last:border-0">
            <div>
              <p className="font-semibold">{lang === "ar" ? s.nameAr : s.nameEn}</p>
              <p className="text-sm text-slate-500">
                {s.durationMin} {t.booking.minutes} · {formatPrice(s.price, me.tenant.timezone, lang)}
              </p>
            </div>
            {canManage && (
              <button onClick={() => remove(s.id)} className="btn-light text-sm text-red-700">
                {d.delete}
              </button>
            )}
          </div>
        ))}
      </div>

      {canManage && (
        <form onSubmit={add} className="card grid gap-3 sm:grid-cols-2">
          <Field label={d.nameAr} name="nameAr" dir="rtl" />
          <Field label={d.nameEn} name="nameEn" dir="ltr" />
          <Field label={d.duration} name="durationMin" type="number" min={5} max={480} defaultValue={30} />
          <Field label={d.price} name="price" type="number" min={0} />
          <button className="btn sm:col-span-2">{d.add}</button>
        </form>
      )}
    </div>
  );
}
