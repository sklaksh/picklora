import type { GameScore } from "./types";

export interface ScoringRules {
  /** Points needed to win a game. */
  target: number;
  winBy: number;
  /** First to this score wins regardless of margin. */
  cap?: number;
  bestOf: 1 | 3 | 5;
}

export const DEFAULT_RULES: ScoringRules = { target: 11, winBy: 2, bestOf: 1 };

/** Game-to targets indexed by loss count: 0 losses → 21, 1 → 15, 2 → 11. */
export const TRIPLE_ELIM_TARGETS: readonly number[] = [21, 15, 11];

export type Side = "a" | "b";
export type Check<T> = ({ valid: true } & T) | { valid: false; reason: string };

function isOver(lead: number, trail: number, rules: ScoringRules): boolean {
  if (lead <= trail || lead < rules.target) return false;
  return lead - trail >= rules.winBy || (rules.cap !== undefined && lead >= rules.cap);
}

/** A final score is valid only if the game was won on its last point, not earlier. */
export function checkGame(score: GameScore, rules: ScoringRules): Check<{ winner: Side }> {
  const { a, b } = score;
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0)) {
    return { valid: false, reason: "Scores must be whole numbers" };
  }
  if (a === b) return { valid: false, reason: "A game can't end tied" };
  const [win, lose] = a > b ? [a, b] : [b, a];
  if (rules.cap !== undefined && win > rules.cap) {
    return { valid: false, reason: `Game is capped at ${rules.cap}` };
  }
  if (!isOver(win, lose, rules)) {
    return {
      valid: false,
      reason: win < rules.target ? `Game is to ${rules.target}` : `Must win by ${rules.winBy}`,
    };
  }
  if (isOver(win - 1, lose, rules)) return { valid: false, reason: "Game would have ended earlier" };
  return { valid: true, winner: a > b ? "a" : "b" };
}

export function checkMatch(
  games: GameScore[],
  rules: ScoringRules,
): Check<{ winner: Side; gamesWon: GameScore }> {
  const needed = Math.ceil(rules.bestOf / 2);
  const won = { a: 0, b: 0 };
  for (const [i, game] of games.entries()) {
    if (won.a === needed || won.b === needed) return { valid: false, reason: "Too many games entered" };
    const check = checkGame(game, rules);
    if (!check.valid) {
      return { valid: false, reason: games.length > 1 ? `Game ${i + 1}: ${check.reason}` : check.reason };
    }
    won[check.winner]++;
  }
  if (won.a < needed && won.b < needed) return { valid: false, reason: `Match is best of ${rules.bestOf}` };
  return { valid: true, winner: won.a > won.b ? "a" : "b", gamesWon: won };
}

/** Winner of recorded games, without re-checking them against the rules. */
export function matchWinner(games: GameScore[]): Side | null {
  let a = 0;
  let b = 0;
  for (const game of games) {
    if (game.a > game.b) a++;
    else if (game.b > game.a) b++;
  }
  return a === b ? null : a > b ? "a" : "b";
}

/** When entries with different loss counts meet, the entry with more losses sets the target. */
export function targetForLosses(targets: readonly number[], losses: readonly number[]): number {
  const level = Math.min(Math.max(0, ...losses), targets.length - 1);
  return targets[level];
}
