import { describe, expect, it } from "vitest";
import { advance, buildBracket, seedOrder, type Bracket } from "./elimination";
import { estimateElimination } from "./estimate";
import { createRng, type Rng } from "./rng";
import { TRIPLE_ELIM_TARGETS } from "./scoring";
import type { GameScore } from "./types";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `e${i + 1}`);

/** Plays every ready match until a champion emerges. `pick` returns true when side a wins. */
function playOut(bracket: Bracket, pick: Rng | (() => boolean), withdrawn: string[] = []) {
  const results: Record<string, GameScore[]> = {};
  for (let step = 0; step < 500; step++) {
    const state = advance(bracket, results, { targets: TRIPLE_ELIM_TARGETS, withdrawn });
    if (state.champion) return { state, results };
    const ready = state.matches.filter((m) => m.status === "ready");
    expect(ready.length).toBeGreaterThan(0);
    for (const m of ready) {
      const aWins = Number(pick()) >= 0.5;
      results[m.id] = [aWins ? { a: m.target, b: 3 } : { a: 3, b: m.target }];
    }
  }
  throw new Error("Bracket never finished");
}

describe("seedOrder", () => {
  it("keeps top seeds apart", () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe("K-loss elimination", () => {
  for (const k of [1, 2, 3]) {
    for (const n of [2, 3, 5, 8, 11, 16, 23]) {
      it(`k=${k}, ${n} entries: everyone but the champion is out after exactly ${k} losses`, () => {
        for (const seed of ["a", "b", "c"]) {
          const bracket = buildBracket(ids(n), k);
          const { state } = playOut(bracket, createRng(`${seed}${k}${n}`));
          const champion = state.champion!;
          expect(state.losses[champion]).toBeLessThan(k);
          for (const id of ids(n)) if (id !== champion) expect(state.losses[id]).toBe(k);

          const played = state.matches.filter((m) => m.status === "done" && !m.automatic).length;
          const estimate = estimateElimination(n, k, TRIPLE_ELIM_TARGETS, { courts: 4 });
          expect(played).toBeGreaterThanOrEqual(estimate.minMatches);
          expect(played).toBeLessThanOrEqual(estimate.maxMatches);

          // Bracket matches only ever hold entries with exactly `level` losses, so targets follow the level.
          for (const m of state.matches.filter((x) => !x.finals)) expect(m.target).toBe(TRIPLE_ELIM_TARGETS[m.level]);
        }
      });
    }
  }

  it("triple elim finals use the target of the entry with more losses", () => {
    // Side a always wins, so seed 1 takes the winners bracket. Finals: 1-loss beats 2-loss (to 11),
    // unbeaten beats 1-loss (to 15), and since that only gives them a second loss, they meet again (to 11).
    const bracket = buildBracket(ids(8), 3);
    const { state } = playOut(bracket, () => true);
    const finals = state.matches.filter((m) => m.finals);
    expect(finals.map((m) => m.target)).toEqual([11, 15, 11]);
    expect(state.champion).toBe("e1");
  });

  it("double elim plays a reset when the losers-bracket champion wins the final", () => {
    const bracket = buildBracket(ids(4), 2);
    const results: Record<string, GameScore[]> = {};
    let state = advance(bracket, results, { targets: [11] });
    for (let step = 0; !state.champion && step < 50; step++) {
      for (const m of state.matches.filter((x) => x.status === "ready")) {
        // Favor side a except in the first final.
        results[m.id] = [m.id === "F1" ? { a: 3, b: 11 } : { a: 11, b: 3 }];
      }
      state = advance(bracket, results, { targets: [11] });
    }
    expect(state.matches.filter((m) => m.finals).map((m) => m.id)).toEqual(["F1", "F2"]);
  });

  it("withdrawn entries forfeit their remaining matches", () => {
    const bracket = buildBracket(ids(8), 3);
    const { state } = playOut(bracket, createRng("w"), ["e1"]);
    expect(state.champion).not.toBe("e1");
    expect(state.losses.e1).toBe(3);
    const e1Played = state.matches.filter((m) => !m.automatic && (m.a === "e1" || m.b === "e1"));
    expect(e1Played.length).toBe(0);
  });

  it("is deterministic", () => {
    const bracket = buildBracket(ids(10), 3);
    expect(playOut(bracket, createRng("d")).state).toEqual(playOut(bracket, createRng("d")).state);
  });
});
