"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, errorText, type Service } from "@/lib/api";
import { formatDateTime, formatPrice, formatTime, todayIn } from "@/lib/format";
import { Field } from "../../Field";

type Clinic = { name: string; timezone: string; services: Service[]; staff: { id: string; name: string }[] };

export function BookingForm({ slug, lang, t }: { slug: string; lang: string; t: Dict }) {
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [missing, setMissing] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slot, setSlot] = useState("");
  const [reload, setReload] = useState(0); // bump to fetch the slots again
  const [error, setError] = useState("");
  const [bookedAt, setBookedAt] = useState("");
  const b = t.booking;

  // 1. Load the clinic, then preselect the first service, staff member and today.
  useEffect(() => {
    api<Clinic>(`/public/${slug}`)
      .then((c) => {
        setClinic(c);
        setServiceId(c.services[0]?.id ?? "");
        setStaffId(c.staff[0]?.id ?? "");
        setDate(todayIn(c.timezone));
      })
      .catch(() => setMissing(true));
  }, [slug]);

  // 2. Whenever the choices change, load the free times.
  useEffect(() => {
    if (!serviceId || !staffId || !date) return;
    const query = new URLSearchParams({ serviceId, staffId, date });
    api<string[]>(`/public/${slug}/slots?${query}`)
      .then((list) => {
        setSlots(list);
        setSlot("");
      })
      .catch((err) => setError(errorText(err)));
  }, [slug, serviceId, staffId, date, reload]);

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email")).trim();
    try {
      const appointment = await api<{ startsAt: string }>(`/public/${slug}/book`, {
        method: "POST",
        body: {
          serviceId,
          staffId,
          startsAt: slot,
          patient: { name: data.get("name"), phone: data.get("phone"), ...(email && { email }) },
        },
      });
      setError("");
      setBookedAt(appointment.startsAt);
    } catch (err) {
      setError(errorText(err)); // e.g. someone else just took this time
      setReload((n) => n + 1);
    }
  }

  if (missing) return <p className="error">{b.notFound}</p>;
  if (!clinic) return <p>{t.dashboard.loading}</p>;

  if (bookedAt) {
    return (
      <div className="card mx-auto max-w-lg space-y-4 text-center">
        <p className="text-xl font-bold text-teal-700">
          {b.success} {formatDateTime(bookedAt, clinic.timezone, lang)}
        </p>
        <button
          className="btn-light"
          onClick={() => {
            setBookedAt("");
            setReload((n) => n + 1);
          }}
        >
          {b.bookAnother}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">
        {b.title} · {clinic.name}
      </h1>

      <div className="card space-y-4">
        <label className="block">
          <span className="label">{b.chooseService}</span>
          <select className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {clinic.services.map((s) => (
              <option key={s.id} value={s.id}>
                {lang === "ar" ? s.nameAr : s.nameEn} · {s.durationMin} {b.minutes} ·{" "}
                {formatPrice(s.price, clinic.timezone, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="label">{b.chooseStaff}</span>
          <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            {clinic.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="label">{b.chooseDate}</span>
          <input
            type="date"
            className="input"
            value={date}
            min={todayIn(clinic.timezone)}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>

        <div>
          <span className="label">{b.chooseTime}</span>
          {slots?.length === 0 && <p className="text-slate-500">{b.noSlots}</p>}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {slots?.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSlot(s)}
                className={s === slot ? "btn" : "btn-light"}
              >
                {formatTime(s, clinic.timezone, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {slot && (
        <form onSubmit={book} className="card space-y-4">
          <Field label={b.yourName} name="name" minLength={2} />
          <Field label={b.phone} name="phone" type="tel" dir="ltr" />
          <Field label={b.emailOptional} name="email" type="email" dir="ltr" required={false} />
          <button className="btn w-full">{b.confirm}</button>
        </form>
      )}

      {error && <p className="error">{error}</p>}
    </div>
  );
}
