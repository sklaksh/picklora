"use client";

import { useState } from "react";
import { fillCourts } from "@/lib/actions";
import { db, type Session } from "@/lib/data";
import { useMe } from "@/lib/me";
import { CourtsStepper } from "./CourtsStepper";
import { VenueInput } from "./VenueInput";
import { Button, Field, inputClass, Sheet } from "./ui";

/** Organizers change the session's details after creating it. Who-can-join stays on the session screen. */
export function SessionSettingsSheet({ session, open, onClose }: { session: Session; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit session">
      <SettingsForm session={session} onSaved={onClose} />
    </Sheet>
  );
}

function SettingsForm({ session, onSaved }: { session: Session; onSaved: () => void }) {
  const me = useMe();
  const [name, setName] = useState(session.name);
  const [venue, setVenue] = useState(session.venue);
  const [startsAt, setStartsAt] = useState(session.startsAt);
  const [courts, setCourts] = useState(session.courts);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        await db.sessions.update(session.id, { name: name.trim() || session.name, venue: venue.trim(), startsAt, courts });
        // More courts: put waiting matches on them now.
        await fillCourts(session.id);
        setSaving(false);
        onSaved();
      }}
    >
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </Field>
      <Field label="Venue">
        <VenueInput value={venue} onChange={setVenue} userId={me?.id} />
      </Field>
      <Field label="Starts">
        <input className={inputClass} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
      </Field>
      <Field label="Courts" group>
        <CourtsStepper value={courts} onChange={setCourts} />
      </Field>
      <Button type="submit" size="lg" disabled={saving}>
        {saving ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
