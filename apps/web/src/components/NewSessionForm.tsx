"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Icon, inputClass, Segmented, TopBar } from "./ui";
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
  const [isDupr, setIsDupr] = useState(false);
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
            { name: name.trim() || "Open play", venue: venue.trim(), startsAt, courts, isDupr, visibility, createdBy: me.id },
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
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Thursday night ladder" maxLength={60} autoFocus />
        </Field>
        <Field label="Venue">
          <input className={inputClass} value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Mosswood Park" maxLength={60} />
        </Field>
        <Field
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
        <Field label="Courts">
          <div className="flex items-center gap-3">
            <Button variant="secondary" aria-label="Fewer courts" onClick={() => setCourts((c) => Math.max(1, c - 1))}>
              <Icon name="minus" />
            </Button>
            <span className="w-12 text-center font-display text-3xl font-semibold tabular-nums">{courts}</span>
            <Button variant="secondary" aria-label="More courts" onClick={() => setCourts((c) => Math.min(30, c + 1))}>
              <Icon name="plus" />
            </Button>
          </div>
        </Field>
        <Field label="Rating" hint={isDupr ? "Players' DUPR ratings seed brackets and balance rotating partners." : "Seeding and partners are random."}>
          <Segmented
            value={isDupr ? "dupr" : "casual"}
            onChange={(v) => setIsDupr(v === "dupr")}
            options={[
              { value: "casual", label: "Casual" },
              { value: "dupr", label: "DUPR" },
            ]}
          />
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
