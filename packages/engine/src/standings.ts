import { matchWinner } from "./scoring";
import type { Id, ScoredMatch } from "./types";

export interface StandingRow {
  entryId: Id;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  winPct: number;
  diffPerMatch: number;
}

export interface StandingsOptions {
  /** Ignore matches involving these entries (the "exclude withdrawn players" policy). */
  exclude?: Iterable<Id>;
}

const EPSILON = 1e-9;

/**
 * Ranks by win % → point differential per match → head-to-head among tied entries → points scored.
 * Rate-based keys keep rankings fair when entries have played different numbers of matches.
 */
export function computeStandings(entryIds: Id[], matches: ScoredMatch[], options: StandingsOptions = {}): StandingRow[] {
  const excluded = new Set(options.exclude ?? []);
  const rows = new Map<Id, StandingRow>(
    entryIds.map((entryId) => [
      entryId,
      { entryId, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, winPct: 0, diffPerMatch: 0 },
    ]),
  );
  const beat = new Map<string, number>();

  for (const match of matches) {
    if ([...match.sideA, ...match.sideB].some((id) => excluded.has(id))) continue;
    const winner = matchWinner(match.games);
    if (!winner) continue;
    const pointsA = match.games.reduce((total, game) => total + game.a, 0);
    const pointsB = match.games.reduce((total, game) => total + game.b, 0);
    const apply = (side: Id[], scored: number, conceded: number, won: boolean) => {
      for (const id of side) {
        const row = rows.get(id);
        if (!row) continue;
        row.played++;
        if (won) row.wins++;
        else row.losses++;
        row.pointsFor += scored;
        row.pointsAgainst += conceded;
      }
    };
    apply(match.sideA, pointsA, pointsB, winner === "a");
    apply(match.sideB, pointsB, pointsA, winner === "b");
    const [winners, losers] = winner === "a" ? [match.sideA, match.sideB] : [match.sideB, match.sideA];
    for (const w of winners) for (const l of losers) beat.set(`${w}>${l}`, (beat.get(`${w}>${l}`) ?? 0) + 1);
  }

  const order = new Map(entryIds.map((id, i) => [id, i]));
  const all = [...rows.values()];
  for (const row of all) {
    row.winPct = row.played ? row.wins / row.played : 0;
    row.diffPerMatch = row.played ? (row.pointsFor - row.pointsAgainst) / row.played : 0;
  }

  const primary = (x: StandingRow, y: StandingRow) =>
    Number(y.played > 0) - Number(x.played > 0) ||
    (Math.abs(y.winPct - x.winPct) > EPSILON ? y.winPct - x.winPct : 0) ||
    (Math.abs(y.diffPerMatch - x.diffPerMatch) > EPSILON ? y.diffPerMatch - x.diffPerMatch : 0);
  all.sort(primary);

  const ranked: StandingRow[] = [];
  for (let i = 0; i < all.length; ) {
    let j = i + 1;
    while (j < all.length && primary(all[i], all[j]) === 0) j++;
    const tied = all.slice(i, j);
    const h2h = (row: StandingRow) => tied.reduce((total, other) => total + (beat.get(`${row.entryId}>${other.entryId}`) ?? 0), 0);
    tied.sort((x, y) => h2h(y) - h2h(x) || y.pointsFor - x.pointsFor || order.get(x.entryId)! - order.get(y.entryId)!);
    ranked.push(...tied);
    i = j;
  }
  return ranked;
}
