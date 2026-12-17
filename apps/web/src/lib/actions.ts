import {
  assignCourts,
  createRng,
  reschedule,
  rotatingDoubles,
  roundRobin,
  shuffle,
  type GameScore,
  type Id,
  type Round,
} from "@picklora/engine";
import { db, loadEventData, type Entry, type EventData, type EventRecord, type Participant, type ScheduledMatch, type Session } from "./data";
import { byPriority, deriveEvent, type EventView, type MatchView } from "./derive";
import { uid } from "./ids";

export async function createSession(input: Omit<Session, "id" | "createdAt">, joinAs?: { userId: Id; name: string }) {
  const id = uid();
  await db.transaction("rw", db.sessions, db.participants, async () => {
    await db.sessions.add({ ...input, id, createdAt: Date.now() });
    if (joinAs) await db.participants.add({ id: uid(), sessionId: id, userId: joinAs.userId, name: joinAs.name, createdAt: Date.now() });
  });
  return id;
}

export async function addParticipant(sessionId: Id, name: string, addedBy: Id, rating?: number, userId?: Id) {
  await db.participants.add({ id: uid(), sessionId, name, rating, userId, addedBy, createdAt: Date.now() });
}

/** Adds a group's members who aren't already in the session (matched by account, or by name for guests). Returns how many were added. */
export async function addGroupToSession(sessionId: Id, members: { userId?: Id; name: string; rating?: number }[], addedBy: Id): Promise<number> {
  return db.transaction("rw", db.participants, async () => {
    const current = await db.participants.where("sessionId").equals(sessionId).toArray();
    const users = new Set(current.flatMap((p) => (p.userId ? [p.userId] : [])));
    const names = new Set(current.map((p) => p.name.trim().toLowerCase()));
    let added = 0;
    for (const m of members) {
      if (m.userId ? users.has(m.userId) : names.has(m.name.trim().toLowerCase())) continue;
      await db.participants.add({ id: uid(), sessionId, name: m.name, rating: m.rating, userId: m.userId, addedBy, createdAt: Date.now() + added });
      added++;
    }
    return added;
  });
}

export async function updateParticipant(id: Id, changes: Partial<Pick<Participant, "name" | "rating" | "userId">>) {
  await db.participants.update(id, changes);
}

export async function removeParticipant(id: Id) {
  await db.participants.delete(id);
}

/** Average rating of an entry's players, when every player has one. */
export function entryRatings(entries: Entry[], participants: Participant[]): Record<Id, number> {
  const rating = new Map(participants.map((p) => [p.id, p.rating]));
  const result: Record<Id, number> = {};
  for (const entry of entries) {
    const values = entry.participantIds.map((id) => rating.get(id));
    if (values.every((v): v is number => v !== undefined)) result[entry.id] = values.reduce((a, b) => a + b, 0) / values.length;
  }
  return result;
}

function toScheduled(eventId: Id, sessionId: Id, revision: number, rounds: Round[]): ScheduledMatch[] {
  return rounds.flatMap((round) =>
    round.matches.map((m, order) => ({ id: m.id, eventId, sessionId, revision, round: m.round, order, sideA: m.sideA, sideB: m.sideB, cancelled: false })),
  );
}

export type EventDraft = Omit<EventRecord, "id" | "seed" | "withdrawn" | "revision" | "createdAt">;

/** Creates the event and generates its schedule (round robin) or seeding (elimination). */
export async function createEvent(draft: EventDraft): Promise<Id> {
  const session = await db.sessions.get(draft.sessionId);
  if (!session) throw new Error("Session not found");
  const participants = await db.participants.where("sessionId").equals(draft.sessionId).toArray();
  const id = uid();
  const seed = uid().slice(0, 8);
  const ratings = session.isDupr ? entryRatings(draft.entries, participants) : undefined;
  let entries = draft.entries;

  if (draft.format === "elimination") {
    // DUPR sessions seed by rating; otherwise random, reproducible from the stored seed.
    const shuffled = shuffle(entries, createRng(seed));
    entries = ratings ? shuffled.sort((x, y) => (ratings[y.id] ?? 0) - (ratings[x.id] ?? 0)) : shuffled;
  }

  const ids = entries.map((entry) => entry.id);
  const idPrefix = `${id}.v1.`;
  const rounds =
    draft.format !== "round_robin"
      ? []
      : draft.mode === "doubles_rotating"
        ? rotatingDoubles(ids, { seed, rounds: draft.rounds ?? 1, courts: session.courts, ratings, idPrefix })
        : roundRobin(ids, { seed, idPrefix });

  await db.transaction("rw", db.events, db.matches, async () => {
    await db.events.add({ ...draft, entries, id, seed, withdrawn: [], revision: 1, createdAt: Date.now() });
    await db.matches.bulkAdd(toScheduled(id, session.id, 1, rounds));
  });
  await fillCourts(session.id);
  return id;
}

export async function deleteEvent(eventId: Id) {
  const event = await db.events.get(eventId);
  if (!event) return;
  await db.transaction("rw", [db.events, db.matches, db.saves, db.courts], async () => {
    await db.matches.where("eventId").equals(eventId).delete();
    await db.saves.where("eventId").equals(eventId).delete();
    await db.courts.where("eventId").equals(eventId).delete();
    await db.events.delete(eventId);
  });
  await fillCourts(event.sessionId);
}

export async function saveScore(match: MatchView, games: GameScore[], baseSaveId: Id | null, savedBy: string) {
  const event = await db.events.get(match.eventId);
  if (!event) return;
  await db.saves.add({
    id: uid(),
    eventId: match.eventId,
    sessionId: event.sessionId,
    matchId: match.id,
    sideA: match.sideA,
    sideB: match.sideB,
    games,
    savedBy,
    deviceTime: Date.now(),
    baseSaveId,
    offline: typeof navigator !== "undefined" && !navigator.onLine,
  });
  await fillCourts(event.sessionId);
}

/** Organizer clears scores saved against a match that no longer applies (removed by a reschedule). */
export async function discardSaves(match: MatchView) {
  await db.saves.bulkDelete(match.saves.map((save) => save.id));
}

/** Round robin only: drop an unplayed match (e.g. a player left mid-game). */
export async function voidMatch(match: MatchView) {
  await db.transaction("rw", db.matches, db.courts, async () => {
    await db.matches.update(match.id, { cancelled: true });
    await db.courts.delete(match.id);
  });
  const event = await db.events.get(match.eventId);
  if (event) await fillCourts(event.sessionId);
}

/** Elimination: the entry forfeits every match it hasn't played. */
export async function setWithdrawn(eventId: Id, withdrawn: Id[]) {
  await db.events.update(eventId, { withdrawn });
  const event = await db.events.get(eventId);
  if (event) await fillCourts(event.sessionId);
}

export interface ReschedulePlan {
  revision: number;
  activeIds: Id[];
  newEntries: Entry[];
  withdrawn: Id[];
  kept: MatchView[];
  removed: MatchView[];
  added: Round[];
  gamesRange: [number, number];
}

/** Default extra rounds for rotating doubles: whatever was still planned. */
export function remainingRounds(view: EventView): number {
  const live = view.matches.filter((m) => m.state !== "cancelled");
  const planned = Math.max(0, ...live.map((m) => m.round));
  const started = Math.max(0, ...live.filter((m) => m.state === "done" || m.state === "on_court").map((m) => m.round));
  return Math.max(1, planned - started);
}

/** Completed and on-court matches are kept untouched; everything unplayed is replaced. */
export function planReschedule(data: EventData, view: EventView, activeIds: Id[], newEntries: Entry[], extraRounds: number): ReschedulePlan {
  const { event, session, participants } = data;
  const live = view.matches.filter((m) => m.state !== "cancelled");
  const kept = live.filter((m) => m.state === "done" || m.state === "on_court");
  const removed = live.filter((m) => m.state !== "done" && m.state !== "on_court");
  const revision = event.revision + 1;
  const allEntries = [...event.entries, ...newEntries];

  const added = reschedule({
    mode: event.mode,
    activeIds,
    kept: kept.map(({ id, round, sideA, sideB }) => ({ id, round, sideA, sideB })),
    seed: `${event.seed}.v${revision}`,
    startRound: Math.max(0, ...kept.map((m) => m.round)) + 1,
    idPrefix: `${event.id}.v${revision}.`,
    courts: session.courts,
    rounds: event.mode === "doubles_rotating" ? extraRounds : undefined,
    ratings: session.isDupr ? entryRatings(allEntries, participants) : undefined,
  });

  const games = new Map(activeIds.map((id) => [id, 0]));
  for (const m of [...kept, ...added.flatMap((round) => round.matches)]) {
    for (const id of [...m.sideA, ...m.sideB]) if (games.has(id)) games.set(id, games.get(id)! + 1);
  }
  const counts = [...games.values()];
  return {
    revision,
    activeIds,
    newEntries,
    withdrawn: allEntries.map((entry) => entry.id).filter((id) => !activeIds.includes(id)),
    kept,
    removed,
    added,
    gamesRange: [Math.min(...counts), Math.max(...counts)],
  };
}

export async function applyReschedule(eventId: Id, plan: ReschedulePlan) {
  const event = await db.events.get(eventId);
  if (!event) return;
  await db.transaction("rw", [db.events, db.matches, db.courts], async () => {
    await db.matches.bulkUpdate(plan.removed.map((m) => ({ key: m.id, changes: { cancelled: true } })));
    await db.matches.bulkAdd(toScheduled(eventId, event.sessionId, plan.revision, plan.added));
    await db.courts.bulkDelete(plan.removed.map((m) => m.id));
    await db.events.update(eventId, {
      entries: [...event.entries, ...plan.newEntries],
      withdrawn: plan.withdrawn,
      revision: plan.revision,
    });
  });
  await fillCourts(event.sessionId);
}

let courtQueue: Promise<void> = Promise.resolve();

/**
 * Put ready matches on free courts across every event in the session.
 * Serialized so two quick saves can't hand out the same court twice.
 */
export function fillCourts(sessionId: Id): Promise<void> {
  courtQueue = courtQueue.then(() => doFillCourts(sessionId)).catch((error) => console.error(error));
  return courtQueue;
}

async function doFillCourts(sessionId: Id) {
  const session = await db.sessions.get(sessionId);
  if (!session) return;
  const events = await db.events.where("sessionId").equals(sessionId).sortBy("createdAt");
  const loaded = await Promise.all(events.map((event) => loadEventData(event.id)));
  const views = loaded.filter((data): data is EventData => !!data).map(deriveEvent);
  const slots = await db.courts.where("sessionId").equals(sessionId).toArray();

  const onCourt = views.flatMap((view) => view.matches.filter((m) => m.state === "on_court"));
  const stale = slots.filter((slot) => !onCourt.some((m) => m.id === slot.matchId)).map((slot) => slot.matchId);
  const used = new Set(onCourt.map((m) => m.court));
  const free = Array.from({ length: session.courts }, (_, i) => i + 1).filter((court) => !used.has(court));
  const ready = views.flatMap((view) => view.matches.filter((m) => m.state === "ready").sort(byPriority));
  const eventOf = new Map(ready.map((m) => [m.id, m.eventId]));

  const assignments = assignCourts(
    ready.map((m) => ({ id: m.id, entryIds: m.playerIds })),
    free,
    onCourt.flatMap((m) => m.playerIds),
  );
  if (!stale.length && !assignments.length) return;
  await db.transaction("rw", db.courts, async () => {
    await db.courts.bulkDelete(stale);
    await db.courts.bulkAdd(
      assignments.map(({ matchId, court }) => ({ matchId, court, sessionId, eventId: eventOf.get(matchId)!, assignedAt: Date.now() })),
    );
  });
}
