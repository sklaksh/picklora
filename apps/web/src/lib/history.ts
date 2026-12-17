import type { Id } from "@picklora/engine";
import { db, loadEventData, type EventRecord, type Session } from "./data";
import { deriveEvent, type EventView } from "./derive";
import { formatLabel } from "./format";

/** How the signed-in user relates to a session. "following" means they opened or unlocked it without joining. */
export type Role = "organizer" | "player" | "following";

export interface EventSummary {
  eventId: Id;
  name: string;
  format: string;
  finished: boolean;
  /** Matches played / total, for events still running. */
  progress: string;
  /** The user's own result, when they played in it. */
  result?: string;
  champion?: boolean;
  /** Who won, once finished. */
  winner?: string;
}

export interface SessionSummary {
  session: Session;
  role: Role;
  events: EventSummary[];
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

function summarize(view: EventView, event: EventRecord, myParticipantId: Id | undefined): EventSummary {
  const entry = myParticipantId ? event.entries.find((e) => e.participantIds.includes(myParticipantId)) : undefined;
  const withdrew = entry && event.withdrawn.includes(entry.id);
  const base = { eventId: event.id, name: event.name, format: formatLabel(event), progress: `${view.played}/${view.total} played` };

  if (view.elimination) {
    const { rows, champion } = view.elimination;
    const finished = champion !== null;
    const index = entry ? rows.findIndex((row) => row.entryId === entry.id) : -1;
    const row = rows[index];
    const record = row ? `${row.wins}–${row.losses}` : "";
    let result: string | undefined;
    if (row) {
      if (withdrew) result = `Withdrew · ${record}`;
      else if (champion === entry!.id) result = "Champion";
      else if (finished) result = `${ordinal(index + 1)} of ${rows.length} · ${record}`;
      else if (row.wins + row.losses > 0) result = `${row.out ? "Out" : "Still in"} · ${record}`;
    }
    return { ...base, finished, result, champion: !!entry && champion === entry.id, winner: champion ? view.nameOf(champion) : undefined };
  }

  const finished = view.total > 0 && view.played === view.total;
  const index = entry ? view.standings.findIndex((row) => row.entryId === entry.id) : -1;
  const row = view.standings[index];
  const record = row ? `${row.wins}–${row.losses}` : "";
  let result: string | undefined;
  if (row && row.played > 0) {
    if (withdrew) result = `Withdrew · ${record}`;
    else if (finished) result = `${ordinal(index + 1)} of ${view.standings.length} · ${record}`;
    else result = `${record} so far`;
  }
  const top = view.standings[0];
  return {
    ...base,
    finished,
    result,
    champion: finished && index === 0,
    winner: finished && top?.played ? view.nameOf(top.entryId) : undefined,
  };
}

/** Every session on this device with the user's role and per-event results, derived from the synced data. */
export async function loadMySessions(userId: Id): Promise<SessionSummary[]> {
  const sessions = await db.sessions.toArray();
  return Promise.all(
    sessions.map(async (session) => {
      const participants = await db.participants.where("sessionId").equals(session.id).toArray();
      const mine = participants.find((p) => p.userId === userId);
      const role: Role = session.createdBy === userId ? "organizer" : mine ? "player" : "following";
      const events = await db.events.where("sessionId").equals(session.id).sortBy("createdAt");
      const summaries = await Promise.all(
        events.map(async (event) => {
          const data = await loadEventData(event.id);
          return data ? summarize(deriveEvent(data), data.event, mine?.id) : null;
        }),
      );
      return { session, role, events: summaries.filter((s): s is EventSummary => s !== null) };
    }),
  );
}

/** The last few venues the user played at or ran, newest first, for the venue picker. */
export async function recentVenues(userId: Id, limit = 3): Promise<string[]> {
  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const joined = new Set((await db.participants.filter((p) => p.userId === userId).toArray()).map((p) => p.sessionId));
  const sessions = await db.sessions.filter((s) => (s.createdBy === userId || joined.has(s.id)) && !!s.venue.trim() && s.startsAt <= localNow).toArray();
  const venues = new Map<string, string>();
  for (const s of sessions.sort((a, b) => b.startsAt.localeCompare(a.startsAt))) {
    const venue = s.venue.trim();
    if (!venues.has(venue.toLowerCase())) venues.set(venue.toLowerCase(), venue);
  }
  return [...venues.values()].slice(0, limit);
}
