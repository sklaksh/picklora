import { createRng, shuffle } from "./rng";
import type { Id, Round } from "./types";

export interface RoundRobinOptions {
  seed: string;
  idPrefix?: string;
  /** Stop early when there isn't time for a full round robin. */
  maxRounds?: number;
}

/** Everyone plays everyone once (singles or fixed doubles), via the circle method. */
export function roundRobin(entryIds: Id[], options: RoundRobinOptions): Round[] {
  if (entryIds.length < 2) return [];
  const prefix = options.idPrefix ?? "";
  const slots: (Id | null)[] = shuffle(entryIds, createRng(options.seed));
  if (slots.length % 2) slots.push(null);

  const rounds: Round[] = [];
  const count = slots.length;
  for (let r = 1; r < count; r++) {
    const round: Round = { round: r, matches: [], byes: [] };
    for (let i = 0; i < count / 2; i++) {
      const x = slots[i];
      const y = slots[count - 1 - i];
      if (x && y) {
        round.matches.push({ id: `${prefix}r${r}m${round.matches.length + 1}`, round: r, sideA: [x], sideB: [y] });
      } else {
        const sitter = x ?? y;
        if (sitter) round.byes.push(sitter);
      }
    }
    rounds.push(round);
    // Slot 0 stays fixed; everyone else rotates one place.
    slots.splice(1, 0, slots.pop()!);
  }
  return options.maxRounds ? rounds.slice(0, options.maxRounds) : rounds;
}
