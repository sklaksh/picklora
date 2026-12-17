"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/me";
import { GoogleSignIn } from "./GoogleSignIn";
import { Logo } from "./ui";

/** Everything in the app needs a Google account; show the sign-in screen until there is one. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  // Render pages while auth loads (server render, first paint); only ask once we know there's no account.
  if (me !== null) return <>{children}</>;
  return <SignIn />;
}

/** Explains why sign-in is needed based on where the person was headed. After signing in they stay on that page. */
function SignIn() {
  const pathname = usePathname();
  const code = pathname.match(/^\/app\/j\/([A-Za-z0-9]{4})$/)?.[1]?.toUpperCase();
  const invited = pathname.startsWith("/app/s/");

  return (
    <div className="mx-auto grid max-w-sm gap-6 py-16">
      <Logo />
      <div>
        <h1 className="font-display text-2xl font-semibold">
          {code ? (
            <>
              Sign in to join with code <span className="tracking-[0.15em]">{code}</span>
            </>
          ) : invited ? (
            "Sign in to open the session you were invited to"
          ) : (
            "Sign in to Picklora"
          )}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {code || invited ? "One tap with Google and you're in." : "Use your Google account to create sessions, join public ones, or enter a private session's code."}
        </p>
      </div>
      <GoogleSignIn />
    </div>
  );
}
