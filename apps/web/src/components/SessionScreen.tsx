"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { use, useState } from "react";
import { addParticipant, removeParticipant, updateParticipant } from "@/lib/actions";
import { db, type EventRecord, type Participant, type Session } from "@/lib/data";
import { formatLabel, formatWhen, MODE_LABEL } from "@/lib/format";
import { useMe } from "@/lib/me";
import { Badge, Button, ButtonLink, Card, Icon, inputClass, Loading, NotFound, TopBar } from "./ui";

export function SessionScreen({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const session = useLiveQuery(async () => (await db.sessions.get(sessionId)) ?? null, [sessionId]);
  const participants = useLiveQuery(() => db.participants.where("sessionId").equals(sessionId).sortBy("createdAt"), [sessionId]);
  const events = useLiveQuery(() => db.events.where("sessionId").equals(sessionId).sortBy("createdAt"), [sessionId]);

  if (session === null) return <NotFound what="Session" back="/app" />;
  if (!session || !participants || !events) return <Loading />;
  return <SessionView session={session} participants={participants} events={events} />;
}

function SessionView({ session, participants, events }: { session: Session; participants: Participant[]; events: EventRecord[] }) {
  const me = useMe();
  const isOrganizer = session.createdBy === me?.id;
  const amIn = participants.some((p) => p.userId === me?.id);
  const inEvents = new Set(events.flatMap((e) => e.entries.flatMap((entry) => entry.participantIds)));

  return (
    <>
      <TopBar
        back="/app"
        title={session.name}
        subtitle={`${formatWhen(session.startsAt)}${session.venue ? ` · ${session.venue}` : ""}`}
        right={session.isDupr ? <Badge tone="accent">DUPR</Badge> : undefined}
      />

      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Events</h2>
          {isOrganizer && (
            <ButtonLink href={`/app/s/${session.id}/new-event`} size="sm" variant={events.length ? "secondary" : "primary"}>
              <Icon name="plus" className="size-4" /> New event
            </ButtonLink>
          )}
        </div>
        {events.length === 0 ? (
          <Card className="p-5 text-sm text-muted">
            {participants.length < 2
              ? "Add at least two players, then create an event: round robin or a bracket."
              : "No events yet. Create one to generate the schedule."}
          </Card>
        ) : (
          <div className="grid gap-2">
            {events.map((event) => (
              <Link key={event.id} href={`/app/s/${session.id}/e/${event.id}`}>
                <Card className="flex items-center gap-4 p-4 transition hover:border-accent/50">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-display font-semibold">{event.name}</h3>
                    <p className="text-sm text-muted">
                      {formatLabel(event)} · {MODE_LABEL[event.mode]} · {event.entries.length} {event.mode === "doubles_fixed" ? "teams" : "players"}
                    </p>
                  </div>
                  <Icon name="chevron" className="size-5 text-muted" />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">
            Players <span className="text-muted">{participants.length}</span>
          </h2>
          {me && !amIn && (
            <Button size="sm" variant="ball" onClick={() => addParticipant(session.id, me.name, undefined, me.id)}>
              Join session
            </Button>
          )}
        </div>
        {isOrganizer && <AddPlayer session={session} />}
        <Card className="mt-3 divide-y divide-line">
          {participants.length === 0 && <p className="p-4 text-sm text-muted">No players yet.</p>}
          {participants.map((p) => (
            <PlayerRow key={p.id} participant={p} session={session} canEdit={isOrganizer || p.userId === me?.id} locked={inEvents.has(p.id)} />
          ))}
        </Card>
      </section>
    </>
  );
}

function AddPlayer({ session }: { session: Session }) {
  const [name, setName] = useState("");
  const [rating, setRating] = useState("");
  const parsed = parseRating(rating);
  return (
    <form
      className="flex gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || parsed === null) return;
        await addParticipant(session.id, name.trim(), parsed);
        setName("");
        setRating("");
      }}
    >
      <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add player or guest" maxLength={40} aria-label="Player name" />
      {session.isDupr && (
        <input
          className={`${inputClass} w-24`}
          value={rating}
          onChange={(e) => setRating(e.target.value)}
          inputMode="decimal"
          placeholder="DUPR"
          aria-label="DUPR rating"
          aria-invalid={parsed === null}
        />
      )}
      <Button type="submit" disabled={!name.trim() || parsed === null} aria-label="Add player">
        <Icon name="plus" />
      </Button>
    </form>
  );
}

/** undefined: left blank. null: not a valid DUPR rating. */
function parseRating(value: string): number | undefined | null {
  if (!value.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 8 ? Math.round(n * 1000) / 1000 : null;
}

function PlayerRow({ participant, session, canEdit, locked }: { participant: Participant; session: Session; canEdit: boolean; locked: boolean }) {
  const [rating, setRating] = useState(participant.rating?.toString() ?? "");
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-bold text-muted">
        {participant.name.slice(0, 2).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">
        {participant.name}
        {!participant.userId && <span className="ml-2 text-xs text-muted">guest</span>}
      </span>
      {session.isDupr &&
        (canEdit ? (
          <input
            className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-right text-sm tabular-nums"
            value={rating}
            inputMode="decimal"
            placeholder="DUPR"
            aria-label={`DUPR rating for ${participant.name}`}
            onChange={(e) => setRating(e.target.value)}
            onBlur={() => {
              const parsed = parseRating(rating);
              if (parsed !== null) updateParticipant(participant.id, { rating: parsed });
              else setRating(participant.rating?.toString() ?? "");
            }}
          />
        ) : (
          <span className="text-sm tabular-nums text-muted">{participant.rating ?? "–"}</span>
        ))}
      {canEdit && !locked && (
        <button
          type="button"
          onClick={() => removeParticipant(participant.id)}
          aria-label={`Remove ${participant.name}`}
          className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-danger"
        >
          <Icon name="close" className="size-4" />
        </button>
      )}
    </div>
  );
}
