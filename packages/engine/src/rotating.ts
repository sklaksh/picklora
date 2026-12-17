import { createRng, pairKey, shuffle } from "./rng";
import type { Id, Match, Round } from "./types";

export interface RotatingOptions {
  seed: string;
  rounds: number;
  /** Limits matches per round; extra players sit out. */
  courts?: number;
  /** Matches already played; new rounds avoid repeating their partners and opponents. */
  history?: Match[];
  /** DUPR ratings. When present, teams within a match are balanced. */
  ratings?: Record<Id, number>;
  startRound?: number;
  idPrefix?: string;
  /** Random restarts per round; more finds fewer repeats. */
  attempts?: number;
}

const PARTNER_REPEAT = 100;
const OPPONENT_REPEAT = 10;
const RATING_GAP = 20;

/** Doubles where partners change every round (mixer). Entries are individual players. */
export function rotatingDoubles(playerIds: Id[], options: RotatingOptions): Round[] {
  const perRound = Math.min(Math.floor(playerIds.length / 4), options.courts ?? Infinity);
  if (perRound < 1) return [];

  const rng = createRng(options.seed);
  const partners = new Map<string, number>();
  const opponents = new Map<string, number>();
  const games = new Map<Id, number>(playerIds.map((id) => [id, 0]));
  const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

  const record = (match: Match) => {
    for (const side of [match.sideA, match.sideB]) {
      if (side.length === 2) bump(partners, pairKey(side[0], side[1]));
      for (const id of side) games.set(id, (games.get(id) ?? 0) + 1);
    }
    for (const x of match.sideA) for (const y of match.sideB) bump(opponents, pairKey(x, y));
  };
  options.history?.forEach(record);

  const partnerCost = (x: Id, y: Id) => PARTNER_REPEAT * (partners.get(pairKey(x, y)) ?? 0);
  const ratingCost = (team1: Id[], team2: Id[]) => {
    const ratings = options.ratings;
    if (!ratings || [...team1, ...team2].some((id) => ratings[id] === undefined)) return 0;
    const sum = (team: Id[]) => team.reduce((total, id) => total + ratings[id], 0);
    return RATING_GAP * Math.abs(sum(team1) - sum(team2));
  };
  const matchCost = (a1: Id, a2: Id, b1: Id, b2: Id) =>
    partnerCost(a1, a2) +
    partnerCost(b1, b2) +
    OPPONENT_REPEAT *
      [a1, a2].reduce((total, x) => total + (opponents.get(pairKey(x, b1)) ?? 0) + (opponents.get(pairKey(x, b2)) ?? 0), 0) +
    ratingCost([a1, a2], [b1, b2]);

  /** Greedy: each unplaced player takes their least-repeated partner, then the cheapest opponent pair. */
  const group = (playing: Id[]) => {
    const pool = shuffle(playing, rng);
    const groups: Id[][] = [];
    let total = 0;
    while (pool.length) {
      const a1 = pool.shift()!;
      let partnerIndex = 0;
      pool.forEach((id, i) => {
        if (partnerCost(a1, id) < partnerCost(a1, pool[partnerIndex])) partnerIndex = i;
      });
      const a2 = pool.splice(partnerIndex, 1)[0];
      let best: [number, number] = [0, 1];
      let bestCost = Infinity;
      for (let i = 0; i < pool.length; i++) {
        for (let j = i + 1; j < pool.length; j++) {
          const cost = matchCost(a1, a2, pool[i], pool[j]);
          if (cost < bestCost) [best, bestCost] = [[i, j], cost];
        }
      }
      const b2 = pool.splice(best[1], 1)[0];
      const b1 = pool.splice(best[0], 1)[0];
      groups.push([a1, a2, b1, b2]);
      total += bestCost;
    }
    return { groups, total };
  };

  const start = options.startRound ?? 1;
  const prefix = options.idPrefix ?? "";
  const rounds: Round[] = [];
  for (let r = 0; r < options.rounds; r++) {
    const round = start + r;
    // Whoever has played most sits out; ties broken randomly by the shuffle (sort is stable).
    const order = shuffle(playerIds, rng).sort((x, y) => games.get(y)! - games.get(x)!);
    const byes = order.slice(0, playerIds.length - perRound * 4);
    const playing = order.slice(byes.length);

    let best = group(playing);
    for (let attempt = 1; attempt < (options.attempts ?? 80) && best.total > 0; attempt++) {
      const candidate = group(playing);
      if (candidate.total < best.total) best = candidate;
    }

    const matches = best.groups.map(([a1, a2, b1, b2], i) => ({
      id: `${prefix}r${round}m${i + 1}`,
      round,
      sideA: [a1, a2],
      sideB: [b1, b2],
    }));
    matches.forEach(record);
    rounds.push({ round, matches, byes });
  }
  return rounds;
}
