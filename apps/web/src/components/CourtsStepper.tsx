"use client";

import { Button, Icon } from "./ui";

export const MAX_COURTS = 30;

/** − 4 + control for the number of courts. */
export function CourtsStepper({ value, onChange }: { value: number; onChange: (courts: number) => void }) {
  return (
    <div className="flex items-center gap-3">
      <Button variant="secondary" aria-label="Fewer courts" disabled={value <= 1} onClick={() => onChange(Math.max(1, value - 1))}>
        <Icon name="minus" />
      </Button>
      <span className="w-12 text-center font-display text-3xl font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button variant="secondary" aria-label="More courts" disabled={value >= MAX_COURTS} onClick={() => onChange(Math.min(MAX_COURTS, value + 1))}>
        <Icon name="plus" />
      </Button>
    </div>
  );
}
