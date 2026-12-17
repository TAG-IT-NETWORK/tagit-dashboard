"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { DEMO_PLANS } from "@/lib/demo-plans";
import s from "../marketing-landing.module.css";

export function DemoForm({
  plan,
  onPlanChange,
}: {
  plan: string;
  onPlanChange: (plan: string) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "error" | "sent">("idle");
  const [valid, setValid] = useState(false);

  // Read the native fields so autofill and typing before hydration are preserved.
  function validate(form: HTMLFormElement) {
    const data = new FormData(form);
    setValid(
      form.matches(":valid") &&
        ["name", "company"].every((key) => String(data.get(key) ?? "").trim()),
    );
  }

  useEffect(() => {
    if (formRef.current) validate(formRef.current);
  }, []);

  async function submit(form: HTMLFormElement) {
    if (!valid || status === "sending") return;
    const data = new FormData(form);
    setStatus("sending");
    try {
      const res = await fetch("/api/demo-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      setStatus(res.ok ? "sent" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <div className={s.success} role="status">
        <Check aria-hidden="true" />
        <h3>You&apos;re on the list</h3>
        <p>Thanks. We’ll email you to arrange a demo.</p>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      method="post"
      onChange={(event) => validate(event.currentTarget)}
      className={s.form}
      aria-label="Request a demo"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <label>
        Your name
        <input required autoComplete="name" maxLength={200} name="name" />
      </label>
      <label>
        Work email
        <input
          required
          type="email"
          pattern=".+@.+[.].+"
          autoComplete="email"
          maxLength={200}
          name="email"
        />
      </label>
      <label>
        Company
        <input required autoComplete="organization" maxLength={200} name="company" />
      </label>
      <label>
        Plan
        <select name="plan" value={plan} onChange={(e) => onPlanChange(e.target.value)}>
          <option value="">Help me choose</option>
          {DEMO_PLANS.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {/* Honeypot. The server silently drops requests with this field filled. */}
      <input type="text" hidden name="website" tabIndex={-1} autoComplete="off" />
      <button type="submit" className={s.primary} disabled={!valid || status === "sending"}>
        {status === "sending" ? "Sending…" : "Request a demo"}{" "}
        <ArrowRight size={18} aria-hidden="true" />
      </button>
      {status === "error" && (
        <p role="alert">
          Your request wasn&apos;t sent. Try again or email{" "}
          <a href="mailto:info@tagit.network">info@tagit.network</a>.
        </p>
      )}
    </form>
  );
}
