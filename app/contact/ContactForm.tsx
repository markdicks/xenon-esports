"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import type { SubmissionResult } from "@/lib/form-results";
import { submitForm } from "@/lib/submit-form";
import { allowsEmailFollowUp, contactCategories, type ContactCategory } from "@/data/contact-categories";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

const inputClass =
  "mt-2 w-full rounded-md border border-white/12 bg-black/35 px-4 py-3 text-white outline-none transition placeholder:text-steel/55 focus:border-ion focus:ring-2 focus:ring-ion/25";

function Field({
  label,
  name,
  children,
  required = true,
}: {
  label: string;
  name: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-semibold text-white" htmlFor={name}>
      {label}
      {!required ? <span className="text-steel"> optional</span> : null}
      {children}
    </label>
  );
}

export function ContactForm({ initialCategory }: { initialCategory?: ContactCategory }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [subject, setSubject] = useState<string>(initialCategory ?? "");
  const [sentViaDiscord, setSentViaDiscord] = useState(false);
  const emailAllowed = allowsEmailFollowUp(subject);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const formData = new FormData(event.currentTarget);
    const viaDiscord = Boolean(String(formData.get("discordUsername") ?? "").trim());
    setResult(null);
    startTransition(async () => {
      const nextResult = await submitForm("/api/contact", formData);
      setResult(nextResult);

      if (nextResult.success) {
        setSentViaDiscord(viaDiscord);
        formRef.current?.reset();
        setSubject(initialCategory ?? "");
      }
    });
  }

  return (
    <>
      {result?.success ? (
        <div role="status" className="mb-8 rounded-lg bg-ion/10 p-5 ring-1 ring-ion/35">
          <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-ion">
            Enquiry received
          </p>
          <p className="mt-2 text-steel">
            Your public reference is{" "}
            <span className="font-bold text-white">{result.reference}</span>.
          </p>
          <p className="mt-3 text-sm leading-6 text-steel">{sentViaDiscord
            ? "Look out for a private Discord message if the team needs to arrange a meeting."
            : "The team can follow up at the email address you provided."}</p>
        </div>
      ) : null}

      {result && !result.success ? (
        <div role="alert" className="mb-8 rounded-lg bg-volt/10 p-5 ring-1 ring-volt/35">
          <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-volt">
            {result.error === "database"
              ? "Could not save enquiry"
              : result.error === "network" ? "Could not confirm enquiry" : "Check your enquiry"}
          </p>
          <p className="mt-2 text-steel">
            {result.error === "database"
              ? "We couldn’t save your enquiry. Your message is still here, so you can try again in a moment."
              : result.error === "network"
                ? "We could not confirm that your enquiry was received. Check your connection before trying again. Your form has been kept."
                : "Please correct the following fields and submit again."}
          </p>
          {result.error === "validation" && result.fieldErrors ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-steel">
              {Object.entries(result.fieldErrors).flatMap(([field, errors]) =>
                errors.map((error, index) => <li key={`${field}-${index}`}>{error}</li>),
              )}
            </ul>
          ) : null}
        </div>
      ) : null}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        method="post"
        className="grid gap-5 rounded-lg bg-white/[0.04] p-5 ring-1 ring-white/10 sm:p-8"
      >
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          className="hidden"
          aria-hidden="true"
        />

        <Field label="What’s your enquiry about?" name="subject">
          <select id="subject" name="subject" className={inputClass} value={subject} onChange={(event) => setSubject(event.target.value)} required>
            <option value="" disabled>Select a category</option>
            {contactCategories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </Field>

        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Name" name="name">
            <input id="name" name="name" className={inputClass} maxLength={160} autoComplete="name" required />
          </Field>
          <Field label="Email" name="email">
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={255}
              className={inputClass}
              required
            />
          </Field>
        </div>

        <Field label="Discord username or user ID" name="discordUsername" required={!emailAllowed}>
          <input
            id="discordUsername"
            name="discordUsername"
            maxLength={120}
            autoComplete="nickname"
            aria-describedby="contact-follow-up"
            required={!emailAllowed}
            className={inputClass}
          />
        </Field>
        <p id="contact-follow-up" className="text-sm leading-6 text-steel">{emailAllowed
          ? "Prefer email? Leave Discord blank so the team can reply to the email address you provide."
          : <>To receive follow-up, <a className="font-bold text-ion underline underline-offset-4" href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">join Xenon Discord</a> and allow direct messages.</>}</p>

        <Field label="Message" name="message">
          <textarea
            id="message"
            name="message"
            maxLength={4000}
            className={`${inputClass} min-h-40 resize-y`}
            required
          />
        </Field>

        <button
          type="submit"
          disabled={isPending}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-volt px-5 py-3 text-sm font-bold uppercase tracking-[0.14em] text-carbon shadow-signal transition duration-300 hover:-translate-y-0.5 hover:bg-ion focus:outline-none focus:ring-2 focus:ring-ion focus:ring-offset-2 focus:ring-offset-carbon disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "Sending..." : "Send enquiry"}
        </button>
      </form>
    </>
  );
}
