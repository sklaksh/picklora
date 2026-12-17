import { describe, expect, it } from "vitest";
import { checkGame, checkMatch, DEFAULT_RULES, TRIPLE_ELIM_TARGETS, targetForLosses } from "./scoring";

const valid = (a: number, b: number, rules = DEFAULT_RULES) => checkGame({ a, b }, rules).valid;

describe("checkGame", () => {
  it("accepts games won on the last point", () => {
    expect(valid(11, 9)).toBe(true);
    expect(valid(12, 10)).toBe(true);
    expect(valid(3, 11)).toBe(true);
  });

  it("rejects scores that aren't finished or ran past the end", () => {
    expect(valid(11, 10)).toBe(false);
    expect(valid(9, 7)).toBe(false);
    expect(valid(13, 10)).toBe(false);
    expect(valid(15, 3)).toBe(false);
    expect(valid(11, 11)).toBe(false);
    expect(valid(-1, 11)).toBe(false);
  });

  it("applies a point cap", () => {
    const rules = { ...DEFAULT_RULES, cap: 15 };
    expect(valid(15, 14, rules)).toBe(true);
    expect(valid(14, 12, rules)).toBe(true);
    expect(valid(16, 14, rules)).toBe(false);
  });

  it("supports win by 1", () => {
    const rules = { ...DEFAULT_RULES, winBy: 1 };
    expect(valid(11, 10, rules)).toBe(true);
    expect(valid(12, 10, rules)).toBe(false);
  });
});

describe("checkMatch", () => {
  const bestOf3 = { ...DEFAULT_RULES, bestOf: 3 as const };

  it("finds the winner of a best of 3", () => {
    const result = checkMatch([{ a: 11, b: 5 }, { a: 5, b: 11 }, { a: 11, b: 3 }], bestOf3);
    expect(result).toMatchObject({ valid: true, winner: "a" });
  });

  it("rejects extra or missing games", () => {
    expect(checkMatch([{ a: 11, b: 5 }, { a: 11, b: 3 }, { a: 11, b: 2 }], bestOf3).valid).toBe(false);
    expect(checkMatch([{ a: 11, b: 5 }], bestOf3).valid).toBe(false);
  });
});

describe("targetForLosses", () => {
  it("uses the target of whichever entry has more losses", () => {
    expect(targetForLosses(TRIPLE_ELIM_TARGETS, [0, 0])).toBe(21);
    expect(targetForLosses(TRIPLE_ELIM_TARGETS, [0, 1])).toBe(15);
    expect(targetForLosses(TRIPLE_ELIM_TARGETS, [0, 2])).toBe(11);
    expect(targetForLosses(TRIPLE_ELIM_TARGETS, [1, 2])).toBe(11);
  });
});
