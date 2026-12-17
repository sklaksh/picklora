"use client";

import { useEffect, useState } from "react";
import { fillCourts } from "./actions";
import {
  applyRemote,
  db,
  keyOf,
  onOutboxAdded,
  SYNCED_TABLES,
  type CourtSlot,
  type EventRecord,
  type OutboxItem,
  type Participant,
  type ScheduledMatch,
  type ScoreSave,
  type Session,
  type SyncedTable,
} from "./data";
import { getSupabase } from "./supabase";

/*
 * Local-first sync. Writes land in IndexedDB and the outbox; push sends them in order.
 * Pull replaces a session's local rows with the server's, except rows with unpushed local changes.
 * Realtime notifications trigger a pull, so every phone at the session sees changes within a second or two.
 */

type Row = Record<string, unknown>;

const REMOTE: Record<SyncedTable, { name: string; pk: string }> = {
  sessions: { name: "sessions", pk: "id" },
  participants: { name: "participants", pk: "id" },
  events: { name: "events", pk: "id" },
  matches: { name: "matches", pk: "id" },
  courts: { name: "court_slots", pk: "match_id" },
  saves: { name: "score_saves", pk: "id" },
};

const toRemote = {
  sessions: (s: Session): Row => ({
    id: s.id,
    name: s.name,
    venue: s.venue,
    starts_at: s.startsAt,
    courts: s.courts,
    is_dupr: s.isDupr,
    created_by: s.createdBy,
    created_at: s.createdAt,
  }),
  participants: (p: Participant): Row => ({
    id: p.id,
    session_id: p.sessionId,
    user_id: p.userId ?? null,
    name: p.name,
    rating: p.rating ?? null,
    created_at: p.createdAt,
  }),
  events: (e: EventRecord): Row => ({
    id: e.id,
    session_id: e.sessionId,
    name: e.name,
    format: e.format,
    mode: e.mode,
    k: e.k,
    rules: e.rules,
    targets: e.targets,
    rounds: e.rounds ?? null,
    seed: e.seed,
    entries: e.entries,
    withdrawn: e.withdrawn,
    exclude_withdrawn: e.excludeWithdrawn,
    revision: e.revision,
    created_at: e.createdAt,
  }),
  matches: (m: ScheduledMatch): Row => ({
    id: m.id,
    event_id: m.eventId,
    session_id: m.sessionId,
    revision: m.revision,
    round: m.round,
    position: m.order,
    side_a: m.sideA,
    side_b: m.sideB,
    cancelled: m.cancelled,
  }),
  courts: (c: CourtSlot): Row => ({
    match_id: c.matchId,
    session_id: c.sessionId,
    event_id: c.eventId,
    court: c.court,
    assigned_at: c.assignedAt,
  }),
  saves: (s: ScoreSave): Row => ({
    id: s.id,
    session_id: s.sessionId,
    event_id: s.eventId,
    match_id: s.matchId,
    side_a: s.sideA,
    side_b: s.sideB,
    games: s.games,
    saved_by: s.savedBy,
    device_time: s.deviceTime,
    base_save_id: s.baseSaveId,
    offline: s.offline,
  }),
};

/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from PostgREST */
const toLocal = {
  sessions: (r: any): Session => ({
    id: r.id,
    name: r.name,
    venue: r.venue,
    startsAt: r.starts_at,
    courts: r.courts,
    isDupr: r.is_dupr,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
  }),
  participants: (r: any): Participant => ({
    id: r.id,
    sessionId: r.session_id,
    userId: r.user_id ?? undefined,
    name: r.name,
    rating: r.rating === null ? undefined : Number(r.rating),
    createdAt: Number(r.created_at),
  }),
  events: (r: any): EventRecord => ({
    id: r.id,
    sessionId: r.session_id,
    name: r.name,
    format: r.format,
    mode: r.mode,
    k: r.k,
    rules: r.rules,
    targets: r.targets,
    rounds: r.rounds ?? undefined,
    seed: r.seed,
    entries: r.entries,
    withdrawn: r.withdrawn,
    excludeWithdrawn: r.exclude_withdrawn,
    revision: r.revision,
    createdAt: Number(r.created_at),
  }),
  matches: (r: any): ScheduledMatch => ({
    id: r.id,
    eventId: r.event_id,
    sessionId: r.session_id,
    revision: r.revision,
    round: r.round,
    order: r.position,
    sideA: r.side_a,
    sideB: r.side_b,
    cancelled: r.cancelled,
  }),
  courts: (r: any): CourtSlot => ({
    matchId: r.match_id,
    sessionId: r.session_id,
    eventId: r.event_id,
    court: r.court,
    assignedAt: Number(r.assigned_at),
  }),
  saves: (r: any): ScoreSave => ({
    id: r.id,
    sessionId: r.session_id,
    eventId: r.event_id,
    matchId: r.match_id,
    sideA: r.side_a,
    sideB: r.side_b,
    games: r.games,
    savedBy: r.saved_by,
    deviceTime: Number(r.device_time),
    baseSaveId: r.base_save_id,
    offline: r.offline,
  }),
};
/* eslint-enable @typescript-eslint/no-explicit-any */

let userId: string | null = null;

/** Called by auth once the user is known; sync waits until then. */
export function setSyncUser(id: string | null) {
  userId = id;
  if (id) void pushOutbox();
}

// ---------- Push ----------

let pushing: Promise<void> | null = null;
const needsRepull = new Set<string>();

export function pushOutbox(): Promise<void> {
  if (!userId || typeof navigator === "undefined" || !navigator.onLine) return Promise.resolve();
  pushing ??= drain().finally(() => {
    pushing = null;
    for (const sessionId of needsRepull) void pullSession(sessionId, { refillCourts: true }).catch(() => {});
    needsRepull.clear();
  });
  return pushing;
}

async function drain() {
  for (;;) {
    const batch = await db.outbox.orderBy("seq").limit(50).toArray();
    if (!batch.length) return;
    for (const item of batch) {
      const result = await pushOne(item);
      if (result === "retry") return;
      if (result === "rejected") needsRepull.add(item.sessionId);
      await db.outbox.delete(item.seq!);
    }
  }
}

async function pushOne(item: OutboxItem): Promise<"ok" | "retry" | "rejected"> {
  const supabase = getSupabase();
  const { name, pk } = REMOTE[item.table];
  let error;
  if (item.op === "delete") {
    ({ error } = await supabase.from(name).delete().eq(pk, item.key));
  } else {
    const row = await db.table(item.table).get(item.key);
    if (!row) return "ok"; // Deleted since; the delete is further down the outbox.
    const remote = (toRemote[item.table] as (row: unknown) => Row)(row);
    // Saves are append-only; a retried insert that already landed is simply skipped.
    ({ error } = await supabase.from(name).upsert(remote, { ignoreDuplicates: item.table === "saves" }));
  }
  if (!error) return "ok";
  // No Postgres error code means the request never got an answer: keep it and retry later.
  if (!error.code) return "retry";
  // Refused (permissions, a court taken by another phone): the server's version wins.
  console.warn(`Sync rejected ${item.op} ${item.table}/${item.key}:`, error.message);
  return "rejected";
}

onOutboxAdded(() => void pushOutbox());

// ---------- Pull ----------

export async function pullSession(sessionId: string, options: { refillCourts?: boolean } = {}): Promise<boolean> {
  const supabase = getSupabase();
  const bySession = (table: string) => supabase.from(table).select("*").eq("session_id", sessionId);
  const [session, participants, events, matches, courts, saves] = await Promise.all([
    supabase.from("sessions").select("*").eq("id", sessionId).maybeSingle(),
    bySession("participants"),
    bySession("events"),
    bySession("matches"),
    bySession("court_slots"),
    bySession("score_saves"),
  ]);
  const failed = [session, participants, events, matches, courts, saves].find((r) => r.error);
  if (failed?.error) throw failed.error;
  if (!session.data) return false;

  const pending = new Set((await db.outbox.toArray()).map((item) => `${item.table}:${item.key}`));
  const remote: Record<SyncedTable, unknown[]> = {
    sessions: [toLocal.sessions(session.data)],
    participants: (participants.data ?? []).map(toLocal.participants),
    events: (events.data ?? []).map(toLocal.events),
    matches: (matches.data ?? []).map(toLocal.matches),
    courts: (courts.data ?? []).map(toLocal.courts),
    saves: (saves.data ?? []).map(toLocal.saves),
  };

  await applyRemote([...SYNCED_TABLES], async () => {
    for (const table of SYNCED_TABLES) {
      const t = db.table(table);
      const local: { id?: string; matchId?: string }[] =
        table === "sessions" ? await t.where("id").equals(sessionId).toArray() : await t.where("sessionId").equals(sessionId).toArray();
      const rows = remote[table] as { id?: string; matchId?: string }[];
      const remoteKeys = new Set(rows.map((row) => keyOf(table, row)));
      const isPending = (key: string) => pending.has(`${table}:${key}`);
      await t.bulkPut(rows.filter((row) => !isPending(keyOf(table, row))));
      await t.bulkDelete(local.map((row) => keyOf(table, row)).filter((key) => !remoteKeys.has(key) && !isPending(key)));
    }
  });

  if (options.refillCourts && isMember(remote)) await fillCourts(sessionId);
  return true;
}

function isMember(remote: Record<SyncedTable, unknown[]>) {
  const [session] = remote.sessions as Session[];
  return session?.createdBy === userId || (remote.participants as Participant[]).some((p) => p.userId === userId);
}

/** Pull every session this user created, joined or opened. */
export async function pullMySessions() {
  if (!userId || !navigator.onLine) return;
  await pushOutbox();
  const { data, error } = await getSupabase().from("sessions").select("id").order("created_at", { ascending: false }).limit(30);
  if (error) throw error;
  for (const { id } of data ?? []) await pullSession(id);
}

// ---------- Live session ----------

export type SyncStatus = "waiting" | "syncing" | "synced" | "offline" | "missing" | "error";

/** Keeps one session in sync while a screen showing it is mounted. */
export function useSessionSync(sessionId: string, user: string | undefined): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>("waiting");

  useEffect(() => {
    if (!user) return;
    const supabase = getSupabase();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const run = async () => {
      if (!navigator.onLine) return void (cancelled || setStatus("offline"));
      try {
        await pushOutbox();
        await supabase.rpc("view_session", { sid: sessionId });
        const found = await pullSession(sessionId);
        if (!cancelled) setStatus(found ? "synced" : "missing");
      } catch (error) {
        console.warn("Sync failed", error);
        if (!cancelled) setStatus(navigator.onLine ? "error" : "offline");
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(run, 250);
    };

    void run();
    const channel = supabase.channel(`session-${sessionId}`);
    for (const table of ["participants", "events", "matches", "court_slots", "score_saves"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `session_id=eq.${sessionId}` }, schedule);
    }
    channel.on("postgres_changes", { event: "*", schema: "public", table: "sessions", filter: `id=eq.${sessionId}` }, schedule);
    channel.subscribe();
    const goOffline = () => setStatus("offline");
    window.addEventListener("online", schedule);
    window.addEventListener("offline", goOffline);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      void supabase.removeChannel(channel);
      window.removeEventListener("online", schedule);
      window.removeEventListener("offline", goOffline);
    };
  }, [sessionId, user]);

  return status;
}

/** Moves data created before sign-in existed onto the new account and queues all of it for upload. */
export async function adoptLocalData(oldUserId: string, newUserId: string) {
  await db.transaction("rw", db.sessions, db.participants, async () => {
    await db.sessions.toCollection().modify((s) => void (s.createdBy === oldUserId && (s.createdBy = newUserId)));
    await db.participants.toCollection().modify((p) => void (p.userId === oldUserId && (p.userId = newUserId)));
  });
  const items: OutboxItem[] = [];
  for (const table of SYNCED_TABLES) {
    const rows: { id?: string; matchId?: string; sessionId?: string }[] = await db.table(table).toArray();
    for (const row of rows) items.push({ table, key: keyOf(table, row), op: "upsert", sessionId: table === "sessions" ? row.id! : row.sessionId! });
  }
  await db.outbox.bulkAdd(items);
}
