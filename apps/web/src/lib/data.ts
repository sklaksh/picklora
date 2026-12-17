import Dexie, { type EntityTable } from "dexie";
import type { GameScore, Id, PlayMode, ScoringRules } from "@picklora/engine";

/*
 * Local-first storage. Every write lands here first; Supabase sync will push from here later.
 * Only inputs are stored (setup, schedule revisions, score saves). Standings and brackets are derived.
 */

export interface Session {
  id: Id;
  name: string;
  venue: string;
  /** Local date-time, e.g. 2026-12-17T18:30 */
  startsAt: string;
  courts: number;
  isDupr: boolean;
  createdBy: Id;
  createdAt: number;
}

export interface Participant {
  id: Id;
  sessionId: Id;
  /** Set when the participant is a signed-in user; guests have none. */
  userId?: Id;
  name: string;
  rating?: number;
  createdAt: number;
}

export type EventFormat = "round_robin" | "elimination";

/** What competes: one player (singles, rotating doubles) or a team (fixed doubles). */
export interface Entry {
  id: Id;
  name: string;
  participantIds: Id[];
}

export interface EventRecord {
  id: Id;
  sessionId: Id;
  name: string;
  format: EventFormat;
  mode: PlayMode;
  /** Losses that eliminate (elimination only). */
  k: number;
  rules: ScoringRules;
  /** Game-to target by loss count (elimination); round robin uses rules.target. */
  targets: number[];
  /** Rotating doubles: rounds planned. */
  rounds?: number;
  seed: string;
  /** In seed order for elimination. */
  entries: Entry[];
  withdrawn: Id[];
  excludeWithdrawn: boolean;
  revision: number;
  createdAt: number;
}

/** Round robin matches. Elimination matches are derived from the bracket instead. */
export interface ScheduledMatch {
  id: Id;
  eventId: Id;
  revision: number;
  round: number;
  order: number;
  sideA: Id[];
  sideB: Id[];
  cancelled: boolean;
}

export interface CourtSlot {
  matchId: Id;
  sessionId: Id;
  eventId: Id;
  court: number;
  assignedAt: number;
}

export interface ScoreSave {
  id: Id;
  eventId: Id;
  matchId: Id;
  /** Sides when the score was saved, so a stale score can't apply to different players. */
  sideA: Id[];
  sideB: Id[];
  games: GameScore[];
  savedBy: string;
  /** Last write wins on this. */
  deviceTime: number;
  /** The save the person was looking at; null for a first score. */
  baseSaveId: Id | null;
  offline: boolean;
}

class PickloraDB extends Dexie {
  sessions!: EntityTable<Session, "id">;
  participants!: EntityTable<Participant, "id">;
  events!: EntityTable<EventRecord, "id">;
  matches!: EntityTable<ScheduledMatch, "id">;
  courts!: EntityTable<CourtSlot, "matchId">;
  saves!: EntityTable<ScoreSave, "id">;

  constructor() {
    super("picklora");
    this.version(1).stores({
      sessions: "id, createdAt",
      participants: "id, sessionId",
      events: "id, sessionId",
      matches: "id, eventId",
      courts: "matchId, sessionId, eventId",
      saves: "id, eventId, matchId",
    });
  }
}

export const db = new PickloraDB();

export interface EventData {
  event: EventRecord;
  session: Session;
  participants: Participant[];
  matches: ScheduledMatch[];
  saves: ScoreSave[];
  /** Court slots for the whole session, since courts are shared across events. */
  courts: CourtSlot[];
}

export async function loadEventData(eventId: Id): Promise<EventData | null> {
  const event = await db.events.get(eventId);
  if (!event) return null;
  const [session, participants, matches, saves, courts] = await Promise.all([
    db.sessions.get(event.sessionId),
    db.participants.where("sessionId").equals(event.sessionId).sortBy("createdAt"),
    db.matches.where("eventId").equals(eventId).toArray(),
    db.saves.where("eventId").equals(eventId).toArray(),
    db.courts.where("sessionId").equals(event.sessionId).toArray(),
  ]);
  if (!session) return null;
  return { event, session, participants, matches, saves, courts };
}
