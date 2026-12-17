"use client";

import type { SameGroupError } from "@/lib/groups";
import { ButtonLink } from "./ui";

/** The server refused the save: the owner already has a group with exactly these people. */
export function SameGroupWarning({ error }: { error: SameGroupError }) {
  return (
    <div role="alert" className="grid gap-3 rounded-xl border border-warn/40 bg-warn/10 p-4">
      <p className="text-sm">
        This group already exists. You have exactly these players in <strong>{error.groupName}</strong>.
      </p>
      <ButtonLink href={`/app/groups/${error.groupId}`} size="sm" variant="secondary">
        Open {error.groupName}
      </ButtonLink>
    </div>
  );
}
