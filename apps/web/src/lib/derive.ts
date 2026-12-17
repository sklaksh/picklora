import {
  advance,
  buildBracket,
  computeStandings,
  type BracketMatchState,
  type EliminationState,
  type GameScore,
  type Id,
  type StandingRow,
} from "@picklora/engine";
import type { EventData, ScoreSave } from "./data";

export type MatchState = "waiting" | "ready" | "on_court" | "done" | "auto" | "cancelled";

export interface MatchView {
  id: Id;
  eventId: Id;
  round: number;
  /** Bracket level (losses); 0 for round robin. */
  level: number;
  finals: boolean;
  stage: string;
  sideA: Id[];
  sideB: Id[];
  /** Shown when a side is empty: "TBD" or "Bye". */
  placeholderA?: string;
  placeholderB?: string;
  /** Participants on court, for keeping people off two courts at once. */
  playerIds: Id[];
  state: MatchState;
  court?: number;
  target: number;
  saves: ScoreSave[];
  /** The save that counts (last write wins). */
  current?: ScoreSave;
  flag?: "edited" | "conflict";
  note?: string;
}

export interface EliminationRow {
  entryId: Id;
  wins: number;
  losses: number;
  out: boolean;
}

export interface EventView {
  matches: MatchView[];
  nameOf: (entryId: Id) => string;
  standings: StandingRow[];
  elimination?: { rows: EliminationRow[]; champion: Id | null };
  played: number;
  total: number;
}

export function levelName(level: number, k: number): string {
  if (k === 1) return "Bracket";
  if (level === 0) return "Winners";
  if (k === 2) return "Losers";
  return level === 1 ? "Losers A" : "Losers B";
}

/** Earlier rounds first; finals last. */
export const byPriority = (x: MatchView, y: MatchView) =>
  Number(x.finals) - Number(y.finals) || x.round - y.round || x.level - y.level;

function groupSaves(saves: ScoreSave[]): Map<Id, ScoreSave[]> {
  const groups = new Map<Id, ScoreSave[]>();
  const sorted = [...saves].sort((x, y) => x.deviceTime - y.deviceTime || x.id.localeCompare(y.id));
  for (const save of sorted) groups.set(save.matchId, [...(groups.get(save.matchId) ?? []), save]);
  return groups;
}

/**
 * The latest save not building on the one before it means two people saved concurrently (usually offline).
 * Only the latest pair matters, so an organizer confirming a score clears the conflict.
 */
function flagFor(saves: ScoreSave[]): MatchView["flag"] {
  if (saves.length < 2) return undefined;
  return saves.at(-1)!.baseSaveId !== saves.at(-2)!.id ? "conflict" : "edited";
}

export function deriveEvent(data: EventData): EventView {
  const { event } = data;
  const names = new Map(event.entries.map((entry) => [entry.id, entry.name]));
  const players = new Map(event.entries.map((entry) => [entry.id, entry.participantIds]));
  const playerIdsOf = (ids: Id[]) => ids.flatMap((id) => players.get(id) ?? [id]);
  const nameOf = (id: Id) => names.get(id) ?? "Unknown";
  const withdrawn = new Set(event.withdrawn);
  const savesByMatch = groupSaves(data.saves);
  const courtOf = new Map(data.courts.map((slot) => [slot.matchId, slot.court]));

  const view: EventView =
    event.format === "round_robin"
      ? deriveRoundRobin()
      : deriveElimination();
  view.played = view.matches.filter((m) => m.state === "done").length;
  view.total = view.matches.filter((m) => m.state !== "cancelled" && m.state !== "auto").length;
  return view;

  function deriveRoundRobin(): EventView {
    const sorted = [...data.matches].sort((x, y) => x.round - y.round || x.revision - y.revision || x.order - y.order);
    const matches = sorted.map((m): MatchView => {
      const saves = savesByMatch.get(m.id) ?? [];
      const current = saves.at(-1);
      const court = courtOf.get(m.id);
      const blocked = [...m.sideA, ...m.sideB].some((id) => withdrawn.has(id));
      const state: MatchState = m.cancelled
        ? "cancelled"
        : current
          ? "done"
          : court
            ? "on_court"
            : blocked
              ? "waiting"
              : "ready";
      const stray = m.cancelled && saves.length > 0;
      return {
        id: m.id,
        eventId: event.id,
        round: m.round,
        level: 0,
        finals: false,
        stage: `Round ${m.round}`,
        sideA: m.sideA,
        sideB: m.sideB,
        playerIds: playerIdsOf([...m.sideA, ...m.sideB]),
        state,
        court: state === "on_court" ? court : undefined,
        target: event.rules.target,
        saves,
        current: m.cancelled ? undefined : current,
        flag: stray ? "conflict" : flagFor(saves),
        note: stray
          ? "A score was saved for this match after a reschedule removed it."
          : state === "waiting"
            ? "A player withdrew. Reschedule to replace this match."
            : undefined,
      };
    });
    const scored = matches
      .filter((m) => m.state === "done" && m.current)
      .map((m) => ({ id: m.id, round: m.round, sideA: m.sideA, sideB: m.sideB, games: m.current!.games }));
    const standings = computeStandings(
      event.entries.map((entry) => entry.id),
      scored,
      { exclude: event.excludeWithdrawn ? event.withdrawn : [] },
    );
    return { matches, nameOf, standings, played: 0, total: 0 };
  }

  function deriveElimination(): EventView {
    const bracket = buildBracket(event.entries.map((entry) => entry.id), event.k);
    const prefix = `${event.id}.`;
    const options = { targets: event.targets, withdrawn: event.withdrawn };

    // A score only counts while the match still has the players it was saved for.
    // Drop mismatches and replay until stable (an upstream correction can change who plays downstream).
    const results = new Map<Id, ScoreSave>();
    for (const [matchId, saves] of savesByMatch) {
      if (matchId.startsWith(prefix)) results.set(matchId.slice(prefix.length), saves.at(-1)!);
    }
    let state: EliminationState;
    for (;;) {
      const games: Record<Id, GameScore[]> = {};
      for (const [id, save] of results) games[id] = save.games;
      state = advance(bracket, games, options);
      const stale = state.matches.filter((s) => {
        const save = results.get(s.id);
        return save && (save.sideA[0] !== s.a || save.sideB[0] !== s.b);
      });
      if (!stale.length) break;
      stale.forEach((s) => results.delete(s.id));
    }

    const matches = state.matches.map((s: BracketMatchState): MatchView => {
      const id = prefix + s.id;
      const saves = savesByMatch.get(id) ?? [];
      const court = courtOf.get(id);
      const played = s.status === "done" && !s.automatic;
      const matchState: MatchState =
        s.status === "done" ? (s.automatic ? "auto" : "done") : s.status === "ready" ? (court ? "on_court" : "ready") : "waiting";
      const stray = saves.length > 0 && !played;
      const sides = [s.a, s.b].filter((x): x is Id => !!x);
      return {
        id,
        eventId: event.id,
        round: s.round,
        level: s.level,
        finals: s.finals,
        stage: s.finals ? `Final ${s.round}` : `${levelName(s.level, event.k)} · Round ${s.round}`,
        sideA: s.a ? [s.a] : [],
        sideB: s.b ? [s.b] : [],
        placeholderA: s.a === null ? "Bye" : s.a === undefined ? "TBD" : undefined,
        placeholderB: s.b === null ? "Bye" : s.b === undefined ? "TBD" : undefined,
        playerIds: playerIdsOf(sides),
        state: matchState,
        court: matchState === "on_court" ? court : undefined,
        target: s.target,
        saves,
        current: played ? saves.at(-1) : undefined,
        flag: stray ? "conflict" : flagFor(saves),
        note: stray
          ? "A score was saved before the players in this match changed. Check the bracket."
          : s.automatic && s.loser
            ? "Walkover: a player withdrew."
            : undefined,
      };
    });

    const wins = new Map<Id, number>();
    for (const s of state.matches) {
      if (s.status === "done" && !s.automatic && s.winner) wins.set(s.winner, (wins.get(s.winner) ?? 0) + 1);
    }
    const rows = event.entries
      .map((entry) => ({
        entryId: entry.id,
        wins: wins.get(entry.id) ?? 0,
        losses: state.losses[entry.id] ?? 0,
        out: (state.losses[entry.id] ?? 0) >= event.k,
      }))
      .sort(
        (x, y) =>
          Number(y.entryId === state.champion) - Number(x.entryId === state.champion) ||
          Number(x.out) - Number(y.out) ||
          x.losses - y.losses ||
          y.wins - x.wins,
      );
    return { matches, nameOf, standings: [], elimination: { rows, champion: state.champion }, played: 0, total: 0 };
  }
}
