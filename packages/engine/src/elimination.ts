import { matchWinner, targetForLosses } from "./scoring";
import type { GameScore, Id } from "./types";

/*
 * One engine for single, double and triple elimination: an entry is out after K losses.
 *
 * Level L holds entries with exactly L losses. Level 0 is a standard seeded bracket. Each lower
 * level is fed by the losers of the level above, arriving in waves (one wave per round up there).
 * Level champions then meet in finals, which continue until only one entry has fewer than K losses.
 */

export type Source = { kind: "seed"; seed: number } | { kind: "winner" | "loser"; matchId: Id };

export interface BracketMatch {
  id: Id;
  level: number;
  round: number;
  a: Source;
  b: Source;
}

export interface Bracket {
  /** Losses that eliminate an entry: 1 single, 2 double, 3 triple. */
  k: number;
  size: number;
  /** Entry ids in seed order (index 0 is seed 1). */
  seeds: Id[];
  matches: BracketMatch[];
  /** Where each level's champion comes from; null when a level gets no entries. */
  champions: (Source | null)[];
}

/** Standard seeding positions, e.g. size 8 → 1 8 4 5 2 7 3 6, so top seeds meet last. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2;
    order = order.flatMap((seed) => [seed, next + 1 - seed]);
  }
  return order;
}

export function buildBracket(seeds: Id[], k: number): Bracket {
  if (seeds.length < 2) throw new Error("Elimination needs at least 2 entries");
  if (!Number.isInteger(k) || k < 1) throw new Error("k must be a positive integer");
  let size = 1;
  while (size < seeds.length) size *= 2;

  const matches: BracketMatch[] = [];
  const champions: (Source | null)[] = [];
  let incoming: Source[][] = [];

  for (let level = 0; level < k; level++) {
    let round = 0;
    const loserWaves: Source[][] = [];
    const play = (pairs: [Source, Source][]): Source[] => {
      round++;
      const winners: Source[] = [];
      const losers: Source[] = [];
      pairs.forEach(([a, b], i) => {
        const id = `L${level}R${round}M${i + 1}`;
        matches.push({ id, level, round, a, b });
        winners.push({ kind: "winner", matchId: id });
        losers.push({ kind: "loser", matchId: id });
      });
      loserWaves.push(losers);
      return winners;
    };
    const halve = (list: Source[]) =>
      play(Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i], list[2 * i + 1]] as [Source, Source]));

    let survivors: Source[];
    if (level === 0) {
      survivors = seedOrder(size).map((seed) => ({ kind: "seed", seed }));
      while (survivors.length > 1) survivors = halve(survivors);
    } else {
      survivors = [];
      incoming.forEach((wave, i) => {
        if (!survivors.length) {
          survivors = [...wave];
          return;
        }
        let dropIns = arrangeWave(wave, i);
        while (survivors.length > dropIns.length) survivors = halve(survivors);
        while (dropIns.length > survivors.length) dropIns = halve(dropIns);
        survivors = play(survivors.map((s, j) => [s, dropIns[j]]));
      });
      while (survivors.length > 1) survivors = halve(survivors);
    }
    champions.push(survivors[0] ?? null);
    incoming = loserWaves;
  }

  return { k, size, seeds: [...seeds], matches, champions };
}

/** Vary how dropping entries line up against survivors, so early rematches are less likely. */
function arrangeWave(wave: Source[], index: number): Source[] {
  let arranged = index % 2 ? [...wave].reverse() : [...wave];
  if (Math.floor(index / 2) % 2 && arranged.length > 1) {
    const half = arranged.length / 2;
    arranged = [...arranged.slice(half), ...arranged.slice(0, half)];
  }
  return arranged;
}

export type MatchStatus = "pending" | "ready" | "done";

export interface BracketMatchState {
  id: Id;
  /** Bracket level; for finals, the highest loss count of the two entries. */
  level: number;
  round: number;
  finals: boolean;
  /** undefined: not decided yet. null: empty slot (bye). */
  a: Id | null | undefined;
  b: Id | null | undefined;
  status: MatchStatus;
  /** Resolved without play: a bye or a withdrawal. */
  automatic: boolean;
  winner?: Id | null;
  loser?: Id | null;
  target: number;
}

export interface EliminationState {
  /** Bracket matches in build order, then finals in play order. */
  matches: BracketMatchState[];
  losses: Record<Id, number>;
  champion: Id | null;
}

export interface AdvanceOptions {
  /** Game-to target indexed by loss count; the last value covers any higher count. */
  targets: readonly number[];
  /** Withdrawn entries forfeit every match they haven't played. */
  withdrawn?: Iterable<Id>;
}

/** Replays recorded results through the bracket. Pure: same inputs, same state. */
export function advance(
  bracket: Bracket,
  results: Record<Id, GameScore[]>,
  options: AdvanceOptions,
): EliminationState {
  const withdrawn = new Set(options.withdrawn ?? []);
  const byId = new Map(bracket.matches.map((match) => [match.id, match]));
  const states = new Map<Id, BracketMatchState>();

  const settle = (
    base: Pick<BracketMatchState, "id" | "level" | "round" | "finals" | "target">,
    a: Id | null | undefined,
    b: Id | null | undefined,
  ): BracketMatchState => {
    const state: BracketMatchState = { ...base, a, b, status: "pending", automatic: false };
    if (a === undefined || b === undefined) return state;
    if (a === null || b === null) return { ...state, status: "done", automatic: true, winner: a ?? b, loser: null };
    const winner = results[base.id] ? matchWinner(results[base.id]) : null;
    if (winner) return { ...state, status: "done", winner: winner === "a" ? a : b, loser: winner === "a" ? b : a };
    if (withdrawn.has(a) || withdrawn.has(b)) {
      const aOut = withdrawn.has(a);
      return { ...state, status: "done", automatic: true, winner: aOut ? b : a, loser: aOut ? a : b };
    }
    return { ...state, status: "ready" };
  };

  const resolve = (id: Id): BracketMatchState => {
    const cached = states.get(id);
    if (cached) return cached;
    const match = byId.get(id)!;
    const state = settle(
      { id, level: match.level, round: match.round, finals: false, target: targetForLosses(options.targets, [match.level]) },
      source(match.a),
      source(match.b),
    );
    states.set(id, state);
    return state;
  };

  const source = (src: Source): Id | null | undefined => {
    if (src.kind === "seed") return bracket.seeds[src.seed - 1] ?? null;
    const state = resolve(src.matchId);
    if (state.status !== "done") return undefined;
    return src.kind === "winner" ? state.winner : state.loser;
  };

  const all = bracket.matches.map((match) => resolve(match.id));
  const losses: Record<Id, number> = Object.fromEntries(bracket.seeds.map((id) => [id, 0]));
  for (const state of all) if (state.status === "done" && state.loser) losses[state.loser]++;

  // Finals: the two champions with the most losses meet; the winner moves on to face the next.
  let champion: Id | null = null;
  const champions = bracket.champions.map((src) => (src ? source(src) : null));
  if (champions.every((id) => id !== undefined)) {
    let alive = champions.flatMap((id, level) => (id ? [{ id, level }] : []));
    for (let round = 1; alive.length > 1; round++) {
      alive.sort((x, y) => losses[y.id] - losses[x.id] || y.level - x.level);
      const [underdog, favored] = alive;
      const pairLosses = [losses[favored.id], losses[underdog.id]];
      const state = settle(
        { id: `F${round}`, level: Math.max(...pairLosses), round, finals: true, target: targetForLosses(options.targets, pairLosses) },
        favored.id,
        underdog.id,
      );
      all.push(state);
      if (state.status !== "done") break;
      const loser = state.loser!;
      losses[loser]++;
      if (losses[loser] >= bracket.k) alive = alive.filter((entry) => entry.id !== loser);
    }
    if (alive.length === 1) champion = alive[0].id;
  }

  return { matches: all, losses, champion };
}

/** Matches per level that will actually be played (byes excluded), known before any results. */
export function countPlayableMatches(bracket: Bracket): number[] {
  const byId = new Map(bracket.matches.map((match) => [match.id, match]));
  const memo = new Map<string, boolean>();
  const empty = (src: Source): boolean => {
    if (src.kind === "seed") return src.seed > bracket.seeds.length;
    const key = `${src.kind}:${src.matchId}`;
    if (!memo.has(key)) {
      const match = byId.get(src.matchId)!;
      const [a, b] = [empty(match.a), empty(match.b)];
      // A bye still produces a winner but never a loser.
      memo.set(key, src.kind === "winner" ? a && b : a || b);
    }
    return memo.get(key)!;
  };
  const counts = Array.from({ length: bracket.k }, () => 0);
  for (const match of bracket.matches) if (!empty(match.a) && !empty(match.b)) counts[match.level]++;
  return counts;
}
