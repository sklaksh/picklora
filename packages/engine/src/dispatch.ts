import type { Id } from "./types";

export interface Dispatchable {
  id: Id;
  entryIds: Id[];
}

export interface CourtAssignment {
  matchId: Id;
  court: number;
}

/**
 * Put ready matches on free courts as soon as courts open, rather than waiting for a whole round.
 * `ready` should already be in priority order; matches with anyone currently on court are skipped.
 */
export function assignCourts(ready: Dispatchable[], freeCourts: number[], busy: Iterable<Id>): CourtAssignment[] {
  const onCourt = new Set(busy);
  const courts = [...freeCourts];
  const assignments: CourtAssignment[] = [];
  for (const match of ready) {
    if (!courts.length) break;
    if (match.entryIds.some((id) => onCourt.has(id))) continue;
    match.entryIds.forEach((id) => onCourt.add(id));
    assignments.push({ matchId: match.id, court: courts.shift()! });
  }
  return assignments;
}
