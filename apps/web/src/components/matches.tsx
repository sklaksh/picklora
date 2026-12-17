"use client";

import { matchWinner, type Id } from "@picklora/engine";
import type { EventView, MatchView } from "@/lib/derive";
import { Card, cx, Icon } from "./ui";

export function sideName(view: EventView, ids: Id[], placeholder?: string): string {
  return ids.length ? ids.map(view.nameOf).join(" / ") : (placeholder ?? "TBD");
}

const levelColor = (match: MatchView) =>
  match.finals ? "bg-lvl-f" : ["bg-lvl-0", "bg-lvl-1", "bg-lvl-2"][match.level] ?? "bg-lvl-2";

function statusLabel(match: MatchView): string {
  switch (match.state) {
    case "on_court":
      return `Court ${match.court}`;
    case "ready":
      return "Up next";
    case "waiting":
      return "Waiting";
    case "auto":
      return match.note ? "Walkover" : "Bye";
    case "cancelled":
      return "Removed";
    default:
      return "";
  }
}

export function FlagBadge({ match }: { match: MatchView }) {
  if (match.flag === "conflict")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-semibold text-warn">
        <Icon name="alert" className="size-3.5" /> Conflict
      </span>
    );
  if (match.flag === "edited") return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted">Edited</span>;
  return null;
}

function SideLine({ name, won, scores }: { name: string; won: boolean; scores?: number[] }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cx("min-w-0 flex-1 truncate", won ? "font-semibold" : scores ? "text-muted" : "")}>{name}</span>
      {scores?.map((score, i) => (
        <span key={i} className={cx("w-7 text-right font-display text-lg tabular-nums", won ? "font-semibold" : "text-muted")}>
          {score}
        </span>
      ))}
    </div>
  );
}

/** Big card for the court board. */
export function MatchCard({ match, view, onOpen }: { match: MatchView; view: EventView; onOpen: (id: Id) => void }) {
  const games = match.current?.games;
  const winner = games ? matchWinner(games) : null;
  return (
    <button type="button" onClick={() => onOpen(match.id)} className="block w-full text-left">
      <Card className="p-4 transition hover:border-accent/50">
        <div className="mb-3 flex items-center gap-2 text-xs">
          {match.court && <span className="rounded-md bg-ball px-2 py-1 font-bold text-ball-ink">Court {match.court}</span>}
          {view.elimination && <span className={cx("size-2 rounded-full", levelColor(match))} />}
          <span className="font-semibold text-muted">{match.stage}</span>
          <span className="text-muted">· to {match.target}</span>
          <span className="ml-auto">
            <FlagBadge match={match} />
          </span>
        </div>
        <div className="grid gap-1.5 text-base">
          <SideLine name={sideName(view, match.sideA, match.placeholderA)} won={winner === "a"} scores={games?.map((g) => g.a)} />
          <SideLine name={sideName(view, match.sideB, match.placeholderB)} won={winner === "b"} scores={games?.map((g) => g.b)} />
        </div>
        {match.state === "on_court" && (
          <div className="mt-4 flex h-11 items-center justify-center rounded-xl bg-accent text-sm font-semibold text-accent-ink">Enter score</div>
        )}
      </Card>
    </button>
  );
}

/** Compact row for schedule and bracket lists. */
export function MatchRow({ match, view, onOpen }: { match: MatchView; view: EventView; onOpen: (id: Id) => void }) {
  const games = match.current?.games;
  const winner = games ? matchWinner(games) : null;
  return (
    <button
      type="button"
      onClick={() => onOpen(match.id)}
      className={cx("flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-surface-2", match.state === "cancelled" && "opacity-55")}
    >
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className={cx("truncate", winner === "a" && "font-semibold", winner === "b" && "text-muted")}>
          {sideName(view, match.sideA, match.placeholderA)}
        </span>
        <span className={cx("truncate", winner === "b" && "font-semibold", winner === "a" && "text-muted")}>
          {sideName(view, match.sideB, match.placeholderB)}
        </span>
      </div>
      {games ? (
        <div className="grid gap-0.5 text-right font-display tabular-nums">
          <span className={cx(winner === "a" ? "font-semibold" : "text-muted")}>{games.map((g) => g.a).join("  ")}</span>
          <span className={cx(winner === "b" ? "font-semibold" : "text-muted")}>{games.map((g) => g.b).join("  ")}</span>
        </div>
      ) : (
        <span className={cx("text-xs font-semibold", match.state === "on_court" ? "rounded-md bg-ball px-2 py-1 text-ball-ink" : "text-muted")}>
          {statusLabel(match)}
        </span>
      )}
      {match.flag && <FlagBadge match={match} />}
    </button>
  );
}
