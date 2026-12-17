"use client";

import { useState, type ReactNode } from "react";
import { signIn, useAuth } from "@/lib/me";
import { Button, Field, inputClass, Logo } from "./ui";

/** Asks for a display name once, which creates a name-only account. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, error } = useAuth();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Render pages while auth loads (server render, first paint); only ask once we know there's no account.
  if (me !== null) return <>{children}</>;

  return (
    <form
      className="mx-auto grid max-w-sm gap-6 py-16"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        await signIn(name.trim());
        setBusy(false);
      }}
    >
      <Logo />
      <div>
        <h1 className="font-display text-2xl font-semibold">What should we call you?</h1>
        <p className="mt-1 text-sm text-muted">Your name shows next to scores you enter. No email or password needed.</p>
      </div>
      <Field label="Your name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} placeholder="e.g. Sam" />
      </Field>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button type="submit" size="lg" disabled={!name.trim() || busy}>
        {busy ? "Signing in…" : "Continue"}
      </Button>
    </form>
  );
}
