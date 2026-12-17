import { describe, expect, it } from "vitest";
import { pairKey } from "./rng";
import { reschedule } from "./reschedule";
import { roundRobin } from "./roundRobin";
import { rotatingDoubles } from "./rotating";
import type { Match, Round } from "./types";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const matchesOf = (rounds: Round[]) => rounds.flatMap((round) => round.matches);

function expectNoOneTwiceInARound(rounds: Round[]) {
  for (const round of rounds) {
    const seen = [...round.byes, ...round.matches.flatMap((m) => [...m.sideA, ...m.sideB])];
    expect(new Set(seen).size).toBe(seen.length);
  }
}

describe("roundRobin", () => {
  it.each([2, 5, 6, 9])("pairs every entry once with %i entries", (n) => {
    const rounds = roundRobin(ids(n), { seed: "s" });
    const pairs = matchesOf(rounds).map((m) => pairKey(m.sideA[0], m.sideB[0]));
    expect(pairs.length).toBe((n * (n - 1)) / 2);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(rounds.length).toBe(n % 2 ? n : n - 1);
    expectNoOneTwiceInARound(rounds);
  });

  it("is reproducible from its seed", () => {
    expect(roundRobin(ids(7), { seed: "x" })).toEqual(roundRobin(ids(7), { seed: "x" }));
  });
});

describe("rotatingDoubles", () => {
  it("never repeats a partner early and keeps everyone busy with 8 players on 2 courts", () => {
    const rounds = rotatingDoubles(ids(8), { seed: "s", rounds: 7, courts: 2 });
    expectNoOneTwiceInARound(rounds);
    const partnerships = matchesOf(rounds).flatMap((m) => [pairKey(m.sideA[0], m.sideA[1]), pairKey(m.sideB[0], m.sideB[1])]);
    expect(new Set(partnerships.slice(0, 12)).size).toBe(12);
    const counts = Object.values(partnerships.reduce<Record<string, number>>((acc, key) => ({ ...acc, [key]: (acc[key] ?? 0) + 1 }), {}));
    expect(Math.max(...counts)).toBeLessThanOrEqual(2);
    expect(rounds.every((round) => round.byes.length === 0)).toBe(true);
  });

  it("rotates sit-outs fairly", () => {
    const rounds = rotatingDoubles(ids(10), { seed: "s", rounds: 5, courts: 2 });
    const games = new Map<string, number>();
    for (const m of matchesOf(rounds)) for (const id of [...m.sideA, ...m.sideB]) games.set(id, (games.get(id) ?? 0) + 1);
    expect([...games.values()].every((count) => count === 4)).toBe(true);
  });

  it("balances teams by rating", () => {
    const ratings = { p1: 5, p2: 4.5, p3: 3, p4: 2.5 };
    const [round] = rotatingDoubles(ids(4), { seed: "s", rounds: 1, ratings });
    const sum = (side: string[]) => side.reduce((total, id) => total + ratings[id as keyof typeof ratings], 0);
    expect(Math.abs(sum(round.matches[0].sideA) - sum(round.matches[0].sideB))).toBe(0);
  });
});

describe("reschedule", () => {
  it("keeps completed matches and finishes the round robin without the withdrawn player", () => {
    const original = roundRobin(ids(6), { seed: "s" });
    const kept = matchesOf(original.slice(0, 2));
    const active = ids(6).filter((id) => id !== "p3");
    const next = reschedule({ mode: "singles", activeIds: active, kept, seed: "r", startRound: 3, idPrefix: "v2-" });

    const added = matchesOf(next);
    expect(added.every((m) => ![...m.sideA, ...m.sideB].includes("p3"))).toBe(true);
    expect(added[0].round).toBe(3);
    expectNoOneTwiceInARound(next);

    // Kept + new covers every pairing among remaining players exactly once.
    const between = (m: Match) => active.includes(m.sideA[0]) && active.includes(m.sideB[0]);
    const pairs = [...kept.filter(between), ...added].map((m) => pairKey(m.sideA[0], m.sideB[0]));
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs.length).toBe((5 * 4) / 2);
  });

  it("adds a late arrival to the remaining schedule", () => {
    const kept = matchesOf(roundRobin(ids(4), { seed: "s" }).slice(0, 1));
    const next = reschedule({ mode: "singles", activeIds: [...ids(4), "late"], kept, seed: "r", startRound: 2, idPrefix: "v2-" });
    const lateMatches = matchesOf(next).filter((m) => [...m.sideA, ...m.sideB].includes("late"));
    expect(lateMatches.length).toBe(4);
  });

  it("continues rotating doubles while avoiding partners already used", () => {
    const players = ids(9);
    const first = rotatingDoubles(players, { seed: "s", rounds: 3, courts: 2 });
    const active = players.filter((id) => id !== "p9");
    const next = reschedule({
      mode: "doubles_rotating",
      activeIds: active,
      kept: matchesOf(first),
      seed: "r",
      startRound: 4,
      idPrefix: "v2-",
      rounds: 2,
      courts: 2,
    });
    expect(next.length).toBe(2);
    expect(matchesOf(next).every((m) => ![...m.sideA, ...m.sideB].includes("p9"))).toBe(true);
    const used = new Set(matchesOf(first).flatMap((m) => [pairKey(m.sideA[0], m.sideA[1]), pairKey(m.sideB[0], m.sideB[1])]));
    const repeats = matchesOf(next).filter((m) => used.has(pairKey(m.sideA[0], m.sideA[1])) || used.has(pairKey(m.sideB[0], m.sideB[1])));
    expect(repeats.length).toBe(0);
  });
});
