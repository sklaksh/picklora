"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMe } from "@/lib/me";
import { GoogleSignIn } from "./GoogleSignIn";
import { Button } from "./ui";

/**
 * Sign in right on the landing page (button or One Tap). Signed-in visitors go straight to their sessions.
 * A code typed here goes to the join link, which joins as soon as they're signed in.
 */
export function LandingActions() {
  const me = useMe();
  const router = useRouter();
  const [code, setCode] = useState("");

  useEffect(() => {
    if (me) router.replace("/app");
  }, [me, router]);

  // While checking for an existing sign-in, hold the space so the page doesn't jump.
  if (me !== null) return <div className="mt-8 h-36" aria-busy="true" />;

  return (
    <div className="mt-8 grid max-w-sm gap-5">
      <GoogleSignIn />
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.length === 4) router.push(`/app/j/${code}`);
        }}
      >
        <label htmlFor="landing-code" className="text-sm text-muted">
          Have a code from a friend?
        </label>
        <div className="flex gap-2">
          <input
            id="landing-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))}
            placeholder="CODE"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-center font-display text-2xl font-semibold uppercase tracking-[0.4em] outline-none placeholder:tracking-[0.2em] placeholder:text-muted/50 focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          <Button type="submit" size="lg" variant="secondary" disabled={code.length !== 4}>
            Join
          </Button>
        </div>
      </form>
    </div>
  );
}
