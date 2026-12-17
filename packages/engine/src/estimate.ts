import { buildBracket, countPlayableMatches } from "./elimination";
import { targetForLosses } from "./scoring";
import type { PlayMode } from "./types";

export interface DurationOptions {
  courts: number;
  /** Roughly 1.1 minutes per point: a game to 11 takes ~12 minutes. */
  minutesPerPoint?: number;
  /** Games per match on average (1 for single games, ~2.5 for best of 3). */
  gamesPerMatch?: number;
  changeoverMinutes?: number;
}

export interface Estimate {
  minMatches: number;
  maxMatches: number;
  minMinutes: number;
  maxMinutes: number;
}

function minutes(targets: number[], options: DurationOptions): number {
  const perPoint = options.minutesPerPoint ?? 1.1;
  const games = options.gamesPerMatch ?? 1;
  const changeover = options.changeoverMinutes ?? 2;
  const total = targets.reduce((sum, target) => sum + target * perPoint * games + changeover, 0);
  return Math.ceil(total / Math.max(1, options.courts));
}

export function estimateRoundRobin(
  mode: PlayMode,
  entryCount: number,
  target: number,
  options: DurationOptions & { rounds?: number },
): Estimate {
  let count: number;
  if (mode === "doubles_rotating") {
    count = (options.rounds ?? 0) * Math.min(Math.floor(entryCount / 4), options.courts);
  } else {
    const full = (entryCount * (entryCount - 1)) / 2;
    const perRound = Math.floor(entryCount / 2);
    count = options.rounds ? Math.min(full, options.rounds * perRound) : full;
  }
  const time = minutes(Array(count).fill(target), options);
  return { minMatches: count, maxMatches: count, minMinutes: time, maxMinutes: time };
}

/**
 * Every eliminated entry takes exactly K losses and the champion takes 0..K-1,
 * so total matches is K(n-1) plus however many losses the champion picks up.
 */
export function estimateElimination(
  entryCount: number,
  k: number,
  targets: readonly number[],
  options: DurationOptions,
): Estimate {
  const bracket = buildBracket(Array.from({ length: entryCount }, (_, i) => `e${i}`), k);
  const byLevel = countPlayableMatches(bracket);
  const levelTargets = byLevel.flatMap((count, level) => Array(count).fill(targetForLosses(targets, [level])));
  const minMatches = k * (entryCount - 1);
  const maxMatches = minMatches + k - 1;
  const finalsTarget = targetForLosses(targets, [k - 1]);
  const finals = (count: number) => Array(Math.max(0, count - levelTargets.length)).fill(finalsTarget);
  return {
    minMatches,
    maxMatches,
    minMinutes: minutes([...levelTargets, ...finals(minMatches)], options),
    maxMinutes: minutes([...levelTargets, ...finals(maxMatches)], options),
  };
}
