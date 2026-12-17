"use client";

import { useState, type ReactNode } from "react";
import { setMyName, useMe } from "@/lib/me";
import { Button, Field, inputClass, Logo } from "./ui";

/** Asks for a display name once. Replaced by real sign-in when Supabase is connected. */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const [name, setName] = useState("");
  // Render pages while the name is unknown (server render, first paint); only ask once we know there isn't one.
  if (me !== null) return <>{children}</>;

  return (
    <form
      className="mx-auto grid max-w-sm gap-6 py-16"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) setMyName(name.trim());
      }}
    >
      <Logo />
      <div>
        <h1 className="font-display text-2xl font-semibold">What should we call you?</h1>
        <p className="mt-1 text-sm text-muted">Your name shows next to scores you enter.</p>
      </div>
      <Field label="Your name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} placeholder="e.g. Sam" />
      </Field>
      <Button type="submit" size="lg" disabled={!name.trim()}>
        Continue
      </Button>
    </form>
  );
}
