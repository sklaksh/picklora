import Dexie, { type EntityTable, type Transaction } from "dexie";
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
  /** Public: any signed-in user can find and join. Private: needs the join code. Older local rows may lack it (private). */
  visibility?: "public" | "private";
  /** Assigned by the server, so it appears after the first sync. */
  joinCode?: string;
  createdBy: Id;
  createdAt: number;
}

export interface Participant {
  id: Id;
  sessionId: Id;
  /** Set when the participant is a signed-in user; guests have none. */
  userId?: Id;
  name: string;
  /** Who added them; they can take them back out. Set by the server from the pushing account. */
  addedBy?: Id;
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
  sessionId: Id;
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
  sessionId: Id;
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

export const SYNCED_TABLES = ["sessions", "participants", "events", "matches", "courts", "saves"] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** A local change waiting to be pushed to the server, in the order it happened. */
export interface OutboxItem {
  seq?: number;
  table: SyncedTable;
  key: Id;
  op: "upsert" | "delete";
  sessionId: Id;
}

class PickloraDB extends Dexie {
  sessions!: EntityTable<Session, "id">;
  participants!: EntityTable<Participant, "id">;
  events!: EntityTable<EventRecord, "id">;
  matches!: EntityTable<ScheduledMatch, "id">;
  courts!: EntityTable<CourtSlot, "matchId">;
  saves!: EntityTable<ScoreSave, "id">;
  outbox!: EntityTable<OutboxItem, "seq">;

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
    this.version(2)
      .stores({
        matches: "id, eventId, sessionId",
        saves: "id, eventId, matchId, sessionId",
        outbox: "++seq",
      })
      .upgrade(async (tx) => {
        const events: EventRecord[] = await tx.table("events").toArray();
        const sessionOf = new Map(events.map((event) => [event.id, event.sessionId]));
        await tx.table("matches").toCollection().modify((m: ScheduledMatch) => void (m.sessionId = sessionOf.get(m.eventId)!));
        await tx.table("saves").toCollection().modify((s: ScoreSave) => void (s.sessionId = sessionOf.get(s.eventId)!));
      });
  }
}

export const db = new PickloraDB();

export const keyOf = (table: SyncedTable, row: { id?: Id; matchId?: Id }): Id => (table === "courts" ? row.matchId! : row.id!);
const sessionOf = (table: SyncedTable, row: { id?: Id; sessionId?: Id }): Id => (table === "sessions" ? row.id! : row.sessionId!);

/*
 * Every local write to a synced table is queued in the outbox automatically, so actions don't need to know about sync.
 * Writes that come from the server are applied in a transaction marked as remote and are not queued back.
 */
const remoteTransactions = new WeakSet<Transaction>();
const queued = new WeakMap<Transaction, OutboxItem[]>();
const outboxListeners = new Set<() => void>();

export function onOutboxAdded(listener: () => void) {
  outboxListeners.add(listener);
  return () => outboxListeners.delete(listener);
}

export function applyRemote(tables: SyncedTable[], apply: () => Promise<void>) {
  return db.transaction("rw", tables, async (tx) => {
    remoteTransactions.add(tx);
    await apply();
  });
}

function queue(tx: Transaction, item: OutboxItem) {
  if (remoteTransactions.has(tx) || (tx as unknown as { mode: string }).mode === "versionchange") return;
  let items = queued.get(tx);
  if (!items) {
    const list: OutboxItem[] = (items = []);
    queued.set(tx, list);
    // Written after commit; if the app dies in between, the next full sync still catches the row.
    tx.on("complete", () => {
      db.outbox.bulkAdd(list).then(() => outboxListeners.forEach((listener) => listener()));
    });
  }
  items.push(item);
}

for (const table of SYNCED_TABLES) {
  const t = db.table(table);
  t.hook("creating", (_key, row, tx) => queue(tx, { table, key: keyOf(table, row), op: "upsert", sessionId: sessionOf(table, row) }));
  t.hook("updating", (_mods, _key, row, tx) => queue(tx, { table, key: keyOf(table, row), op: "upsert", sessionId: sessionOf(table, row) }));
  // Dexie calls this for keys that don't exist too (e.g. bulkDelete); there's nothing to delete then.
  t.hook("deleting", (_key, row, tx) => {
    if (row) queue(tx, { table, key: keyOf(table, row), op: "delete", sessionId: sessionOf(table, row) });
  });
}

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
