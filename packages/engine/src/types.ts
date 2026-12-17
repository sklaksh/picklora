export type Id = string;

export type PlayMode = "singles" | "doubles_fixed" | "doubles_rotating";

/**
 * Sides of a match hold entry ids. An entry is whatever earns standings:
 * a player in singles and rotating doubles, a team in fixed doubles.
 * Rotating doubles therefore has two entries per side.
 */
export interface Match {
  id: Id;
  round: number;
  sideA: Id[];
  sideB: Id[];
}

export interface GameScore {
  a: number;
  b: number;
}

export interface ScoredMatch extends Match {
  games: GameScore[];
}

export interface Round {
  round: number;
  matches: Match[];
  /** Entries sitting out this round. */
  byes: Id[];
}
