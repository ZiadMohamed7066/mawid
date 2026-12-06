"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Dict } from "@/i18n";
import { api, errorText } from "@/lib/api";
import { Field } from "./Field";

/** Preview of the link the API will make from the clinic name (same rule as slugFrom in api/src/auth/auth.service.ts). */
const slugFrom = (name: string) => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30).replace(/^-+|-+$/g, "");
  return slug.length >= 3 ? slug : "clinic-…"; // an Arabic-only name gets "clinic-" + 4 random characters
};

/** The login and signup form (signup just shows more fields). */
export function AuthForm({ mode, lang, t }: { mode: "login" | "signup"; lang: string; t: Dict }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestedSlug, setSuggestedSlug] = useState("");
  const signup = mode === "signup";
  const a = t.auth;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      // The field names below match the API's schema (auth.schemas.ts), so the form data is the body.
      const body = Object.fromEntries(new FormData(event.currentTarget));
      if (!body.slug) delete body.slug; // empty link: the API makes one from the clinic name
      await api(`/auth/${mode}`, { method: "POST", body });
      router.push(`/${lang}/dashboard`); // the API set the login cookie
    } catch (err) {
      setError(errorText(err, t, { 401: a.wrongLogin, 409: a.taken }));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-bold">{signup ? a.signupTitle : a.loginTitle}</h1>

      {signup && (
        <>
          <Field
            label={a.clinicName}
            name="clinicName"
            autoComplete="organization"
            minLength={2}
            onChange={(e) => setSuggestedSlug(e.target.value.trim() ? slugFrom(e.target.value) : "")}
          />
          <Field
            label={a.slug}
            name="slug"
            autoComplete="off"
            hint={a.slugHint}
            dir="ltr"
            pattern="[a-z0-9\-]{3,40}"
            required={false}
            placeholder={suggestedSlug}
          />
          <label className="block">
            <span className="label">{a.timezone}</span>
            <select name="timezone" className="input">
              {Object.entries(t.timezones).map(([zone, city]) => (
                <option key={zone} value={zone}>
                  {city}
                </option>
              ))}
            </select>
          </label>
          <Field label={a.name} name="name" autoComplete="name" minLength={2} />
        </>
      )}

      <Field label={a.email} name="email" type="email" autoComplete="email" dir="ltr" />
      <Field
        label={a.password}
        name="password"
        type="password"
        autoComplete={signup ? "new-password" : "current-password"}
        minLength={signup ? 8 : undefined}
      />

      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn w-full" disabled={busy}>
        {signup ? a.submitSignup : a.submitLogin}
      </button>

      <p className="text-center text-sm text-slate-600">
        {signup ? a.haveAccount : a.noAccount}{" "}
        <Link href={`/${lang}/${signup ? "login" : "signup"}`} className="font-semibold text-teal-700">
          {signup ? a.submitLogin : a.submitSignup}
        </Link>
      </p>
    </form>
  );
}
