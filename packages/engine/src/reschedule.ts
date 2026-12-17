import { createRng, pairKey, shuffle, type Rng } from "./rng";
import { rotatingDoubles } from "./rotating";
import type { Id, Match, PlayMode, Round } from "./types";

export interface RescheduleInput {
  mode: PlayMode;
  /** Entries still playing, including late arrivals. */
  activeIds: Id[];
  /** Matches to keep: everything completed, plus in-progress matches being finished. Never altered. */
  kept: Match[];
  seed: string;
  /** Round number for the first new round, usually one past the last kept round. */
  startRound: number;
  /** Must differ from earlier revisions so match ids stay unique. */
  idPrefix: string;
  courts?: number;
  /** Rotating doubles: how many more rounds to schedule. Other modes: optional cap. */
  rounds?: number;
  ratings?: Record<Id, number>;
}

/**
 * Replace the unplayed part of a round robin after players withdraw or join.
 * Singles and fixed doubles: schedule every pairing among active entries that hasn't happened yet.
 * Rotating doubles: new rounds that account for partners and opponents already seen.
 */
export function reschedule(input: RescheduleInput): Round[] {
  if (input.mode === "doubles_rotating") {
    return rotatingDoubles(input.activeIds, {
      seed: input.seed,
      rounds: input.rounds ?? 0,
      courts: input.courts,
      history: input.kept,
      ratings: input.ratings,
      startRound: input.startRound,
      idPrefix: input.idPrefix,
    });
  }

  const played = new Set<string>();
  const games = new Map<Id, number>(input.activeIds.map((id) => [id, 0]));
  for (const match of input.kept) {
    for (const x of match.sideA) for (const y of match.sideB) played.add(pairKey(x, y));
    for (const id of [...match.sideA, ...match.sideB]) {
      if (games.has(id)) games.set(id, games.get(id)! + 1);
    }
  }
  const pending = new Set<string>();
  input.activeIds.forEach((x, i) =>
    input.activeIds.slice(i + 1).forEach((y) => {
      if (!played.has(pairKey(x, y))) pending.add(pairKey(x, y));
    }),
  );

  const rng = createRng(input.seed);
  let best = packRounds(input, pending, games, rng);
  for (let attempt = 1; attempt < 30; attempt++) {
    const candidate = packRounds(input, pending, games, rng);
    if (candidate.length < best.length) best = candidate;
  }
  return input.rounds ? best.slice(0, input.rounds) : best;
}

/** Greedy rounds: players with the fewest games pick first, each taking the least-played opponent still owed. */
function packRounds(input: RescheduleInput, pending: Set<string>, startGames: Map<Id, number>, rng: Rng): Round[] {
  const remaining = new Set(pending);
  const games = new Map(startGames);
  const rounds: Round[] = [];
  while (remaining.size) {
    const round = input.startRound + rounds.length;
    const order = shuffle(input.activeIds, rng).sort((x, y) => games.get(x)! - games.get(y)!);
    const busy = new Set<Id>();
    const matches: Match[] = [];
    for (const x of order) {
      if (busy.has(x)) continue;
      const y = order.find((id) => id !== x && !busy.has(id) && remaining.has(pairKey(x, id)));
      if (!y) continue;
      busy.add(x).add(y);
      remaining.delete(pairKey(x, y));
      games.set(x, games.get(x)! + 1).set(y, games.get(y)! + 1);
      matches.push({ id: `${input.idPrefix}r${round}m${matches.length + 1}`, round, sideA: [x], sideB: [y] });
    }
    rounds.push({ round, matches, byes: input.activeIds.filter((id) => !busy.has(id)) });
  }
  return rounds;
}
