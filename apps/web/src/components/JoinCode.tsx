"use client";

import { useId, useState } from "react";
import { joinWithCode } from "@/lib/sync";
import { Button, cx } from "./ui";

/** 4-character code entry. Input is uppercased as you type; the server treats codes case-insensitively anyway. */
export function JoinCodeForm({ onJoined, autoFocus }: { onJoined: (sessionId: string) => void; autoFocus?: boolean }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="grid gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (code.length !== 4 || busy) return;
        setBusy(true);
        setError(null);
        const result = await joinWithCode(code);
        setBusy(false);
        if (result.ok) {
          setCode("");
          onJoined(result.sessionId);
        } else setError(result.error);
      }}
    >
      <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wide text-muted">
        Join a private session
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={code}
          onChange={(e) => {
            setError(null);
            setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4));
          }}
          placeholder="CODE"
          autoFocus={autoFocus}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          className={cx(
            "h-12 w-full min-w-0 rounded-xl border bg-surface px-3 text-center font-display text-2xl font-semibold uppercase tracking-[0.4em] outline-none placeholder:tracking-[0.2em] placeholder:text-muted/50 focus:ring-2 focus:ring-accent/25",
            error ? "border-danger" : "border-line focus:border-accent",
          )}
        />
        <Button type="submit" size="lg" disabled={code.length !== 4 || busy}>
          {busy ? "Joining…" : "Join"}
        </Button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </form>
  );
}
