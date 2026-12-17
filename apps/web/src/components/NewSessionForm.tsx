"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CourtsStepper } from "./CourtsStepper";
import { Button, Field, inputClass, Segmented, TopBar } from "./ui";
import { VenueInput } from "./VenueInput";
import { createSession } from "@/lib/actions";
import { nextHalfHour } from "@/lib/format";
import { useMe } from "@/lib/me";

export function NewSessionForm() {
  const router = useRouter();
  const me = useMe();
  const [name, setName] = useState("");
  const [venue, setVenue] = useState("");
  const [startsAt, setStartsAt] = useState(nextHalfHour);
  const [courts, setCourts] = useState(4);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [joining, setJoining] = useState(true);
  const [saving, setSaving] = useState(false);

  return (
    <>
      <TopBar back="/app" title="New session" />
      <form
        className="grid gap-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!me || saving) return;
          setSaving(true);
          const id = await createSession(
            { name: name.trim() || "Open play", venue: venue.trim(), startsAt, courts, visibility, createdBy: me.id },
            joining ? { userId: me.id, name: me.name } : undefined,
          );
          // This page stays mounted after navigating away; start fresh next time.
          setName("");
          setVenue("");
          setStartsAt(nextHalfHour());
          setSaving(false);
          router.push(`/app/s/${id}`);
        }}
      >
        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Thursday night dinks" maxLength={60} autoFocus />
        </Field>
        <Field label="Venue">
          <VenueInput value={venue} onChange={setVenue} userId={me?.id} />
        </Field>
        <Field
          group
          label="Who can join"
          hint={visibility === "private" ? "Only people you give the 4-character code to." : "Anyone signed in can find and join it."}
        >
          <Segmented
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: "private", label: "Private" },
              { value: "public", label: "Public" },
            ]}
          />
        </Field>
        <Field label="Starts">
          <input className={inputClass} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
        </Field>
        <Field label="Courts" group>
          <CourtsStepper value={courts} onChange={setCourts} />
        </Field>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={joining} onChange={(e) => setJoining(e.target.checked)} />
          I&apos;m playing too
        </label>
        <Button type="submit" size="lg" disabled={saving}>
          Create session
        </Button>
      </form>
    </>
  );
}
