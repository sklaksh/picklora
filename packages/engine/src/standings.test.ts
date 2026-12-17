import { describe, expect, it } from "vitest";
import { computeStandings } from "./standings";
import type { ScoredMatch } from "./types";

const match = (id: string, a: string, b: string, scoreA: number, scoreB: number): ScoredMatch => ({
  id,
  round: 1,
  sideA: [a],
  sideB: [b],
  games: [{ a: scoreA, b: scoreB }],
});

describe("computeStandings", () => {
  it("ranks by win % so uneven games played stay fair", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [match("1", "a", "b", 11, 5), match("2", "a", "c", 9, 11), match("3", "b", "c", 11, 2), match("4", "c", "b", 11, 7)],
    );
    // a: 1-1, c: 2-1, b: 1-2
    expect(rows.map((row) => row.entryId)).toEqual(["c", "a", "b"]);
  });

  it("breaks ties by point differential per match, then head-to-head", () => {
    const rows = computeStandings(
      ["a", "b", "c"],
      [match("1", "a", "b", 11, 9), match("2", "b", "c", 11, 9), match("3", "c", "a", 11, 9)],
    );
    // Everyone 1-1 with equal differential; head-to-head is circular, so points scored decides, then entry order.
    expect(rows.map((row) => row.entryId)).toEqual(["a", "b", "c"]);

    const h2h = computeStandings(
      ["a", "b", "x", "y"],
      [match("1", "b", "a", 11, 9), match("2", "a", "x", 11, 9), match("3", "y", "b", 11, 9)],
    );
    // y is 1-0; a and b are both 1-1 with equal differential, and b beat a.
    expect(h2h.slice(0, 3).map((row) => row.entryId)).toEqual(["y", "b", "a"]);
  });

  it("can exclude results against withdrawn entries", () => {
    const matches = [match("1", "a", "w", 11, 0), match("2", "b", "a", 11, 9)];
    const rows = computeStandings(["a", "b", "w"], matches, { exclude: ["w"] });
    expect(rows.find((row) => row.entryId === "a")).toMatchObject({ played: 1, wins: 0 });
  });

  it("credits both partners in doubles", () => {
    const rows = computeStandings(["p1", "p2", "p3", "p4"], [
      { id: "1", round: 1, sideA: ["p1", "p2"], sideB: ["p3", "p4"], games: [{ a: 11, b: 7 }] },
    ]);
    expect(rows.slice(0, 2).map((row) => row.wins)).toEqual([1, 1]);
  });
});
