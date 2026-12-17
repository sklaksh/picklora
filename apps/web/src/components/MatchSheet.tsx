"use client";

import { useState } from "react";
import { checkGame, checkMatch, matchWinner, type GameScore, type ScoringRules } from "@picklora/engine";
import { discardSaves, saveScore, voidMatch } from "@/lib/actions";
import type { EventData } from "@/lib/data";
import type { EventView, MatchView } from "@/lib/derive";
import { formatTime } from "@/lib/format";
import { useMe } from "@/lib/me";
import { useOnline } from "@/lib/online";
import { sideName } from "./matches";
import { Badge, Button, cx, Icon, Sheet } from "./ui";

export function MatchSheet({
  match,
  data,
  view,
  isOrganizer,
  onClose,
}: {
  match: MatchView | undefined;
  data: EventData;
  view: EventView;
  isOrganizer: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!match} onClose={onClose} title={match?.stage ?? ""}>
      {match && <MatchDetail key={match.id} match={match} data={data} view={view} isOrganizer={isOrganizer} onDone={onClose} />}
    </Sheet>
  );
}

function rulesText(rules: ScoringRules, target: number) {
  return `Game to ${target}, win by ${rules.winBy}${rules.bestOf > 1 ? `, best of ${rules.bestOf}` : ""}`;
}

function MatchDetail({ match, data, view, isOrganizer, onDone }: { match: MatchView; data: EventData; view: EventView; isOrganizer: boolean; onDone: () => void }) {
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const rules = data.event.rules;
  const isMember = isOrganizer || data.participants.some((p) => p.userId === me?.id);
  const playable = !match.current && (match.state === "ready" || match.state === "on_court");
  const savedBy = me?.name ?? "Someone";

  const save = async (games: GameScore[], baseSaveId: string | null) => {
    await saveScore(match, games, baseSaveId, savedBy);
    setEditing(false);
    onDone();
  };

  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted">
        {match.court ? `Court ${match.court} · ` : ""}
        {rulesText(rules, match.target)}
      </p>

      {match.note && (
        <div className="flex gap-2 rounded-xl bg-warn/12 p-3 text-sm text-warn">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          {match.note}
        </div>
      )}

      {(playable && isMember) || editing ? (
        <ScoreEntry
          match={match}
          view={view}
          rules={rules}
          initial={editing ? match.current?.games : undefined}
          onSave={(games) => save(games, editing ? match.current!.id : null)}
          onCancel={editing ? () => setEditing(false) : undefined}
        />
      ) : match.current ? (
        <FinalScore match={match} view={view} />
      ) : (
        <div className="grid gap-1 text-base">
          <span>{sideName(view, match.sideA, match.placeholderA)}</span>
          <span className="text-xs text-muted">vs</span>
          <span>{sideName(view, match.sideB, match.placeholderB)}</span>
          {playable && !isMember && <p className="mt-3 text-sm text-muted">Join the session to enter scores.</p>}
          {match.state === "waiting" && !match.note && <p className="mt-3 text-sm text-muted">Waiting for earlier results.</p>}
        </div>
      )}

      {isOrganizer && !editing && (
        <div className="flex flex-wrap gap-2">
          {match.current && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit score
            </Button>
          )}
          {match.current && match.flag === "conflict" && (
            <Button variant="secondary" onClick={() => save(match.current!.games, match.current!.id)}>
              Keep this score
            </Button>
          )}
          {!match.current && match.saves.length > 0 && (
            <Button variant="danger" onClick={() => discardSaves(match)}>
              Discard saved scores
            </Button>
          )}
          {data.event.format === "round_robin" && !match.current && (match.state === "ready" || match.state === "on_court" || match.state === "waiting") && (
            <Button variant="danger" onClick={() => (confirmVoid ? voidMatch(match).then(onDone) : setConfirmVoid(true))}>
              {confirmVoid ? "Tap again to remove match" : "Remove match"}
            </Button>
          )}
        </div>
      )}

      {match.saves.length > 0 && <History match={match} canRestore={isOrganizer} onRestore={(games) => save(games, match.current?.id ?? null)} />}
    </div>
  );
}

function FinalScore({ match, view }: { match: MatchView; view: EventView }) {
  const games = match.current!.games;
  const winner = matchWinner(games);
  return (
    <div className="grid gap-2">
      {(["a", "b"] as const).map((side) => (
        <div key={side} className="flex items-center gap-3">
          <span className={cx("min-w-0 flex-1 truncate text-base", winner === side ? "font-semibold" : "text-muted")}>
            {sideName(view, side === "a" ? match.sideA : match.sideB)}
          </span>
          {games.map((g, i) => (
            <span key={i} className={cx("w-10 text-right font-display text-3xl tabular-nums", winner === side ? "font-semibold" : "text-muted")}>
              {g[side]}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function History({ match, canRestore, onRestore }: { match: MatchView; canRestore: boolean; onRestore: (games: GameScore[]) => void }) {
  const latest = match.saves.at(-1);
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        <Icon name="history" className="size-4" /> Saves
      </h3>
      <ol className="grid gap-2">
        {[...match.saves].reverse().map((save, i, list) => {
          const previous = list[i + 1];
          const concurrent = previous && save.baseSaveId !== previous.id;
          const isLatest = save.id === latest?.id;
          return (
            <li key={save.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm">
              <span className="font-display text-base font-semibold tabular-nums">{save.games.map((g) => `${g.a}–${g.b}`).join(", ")}</span>
              <span className="min-w-0 flex-1 truncate text-muted">
                {save.savedBy} · {formatTime(save.deviceTime)}
                {save.offline && " · offline"}
                {concurrent && " · saved at the same time"}
              </span>
              {isLatest && match.current ? (
                <Badge tone="accent">Counts</Badge>
              ) : (
                canRestore && (
                  <Button size="sm" variant="ghost" onClick={() => onRestore(save.games)}>
                    Restore
                  </Button>
                )
              )}
            </li>
          );
        })}
      </ol>
      {match.saves.length > 1 && <p className="mt-2 text-xs text-muted">The most recent save counts. Earlier saves are kept here.</p>}
    </section>
  );
}

function ScoreEntry({
  match,
  view,
  rules,
  initial,
  onSave,
  onCancel,
}: {
  match: MatchView;
  view: EventView;
  rules: ScoringRules;
  initial?: GameScore[];
  onSave: (games: GameScore[]) => Promise<void>;
  onCancel?: () => void;
}) {
  const online = useOnline();
  const matchRules = { ...rules, target: match.target };
  /** The winner's score for a given loser's score: the target, or win-by more in a longer game, never past the cap. */
  const winningScore = (loser: number) => {
    const score = Math.max(match.target, loser + rules.winBy);
    return rules.cap ? Math.min(rules.cap, score) : score;
  };
  const [games, setGames] = useState<GamePick[]>(() =>
    initial?.length ? initial.map((g) => pickFromScore(g, winningScore)) : [{}],
  );
  const [saving, setSaving] = useState(false);
  const scores = games.map(scoreOf(winningScore));
  const complete = scores.filter((s): s is GameScore => s !== null);
  const check = complete.length === games.length ? checkMatch(complete, matchRules) : null;
  const names = { a: sideName(view, match.sideA), b: sideName(view, match.sideB) };
  const problem = (score: GameScore | null) => {
    if (!score) return undefined;
    const result = checkGame(score, matchRules);
    return result.valid ? undefined : result.reason;
  };

  /** Update one game; in best-of matches, open the next game once this one is done and the match isn't decided. */
  const update = (index: number, change: Partial<GamePick>) =>
    setGames((current) => {
      const next = current.slice(0, index + 1).map((g, i) => (i === index ? { ...g, ...change } : g));
      const done = next.map(scoreOf(winningScore));
      const allDone = done.every((s) => s !== null && checkGame(s, matchRules).valid);
      if (allDone && next.length < rules.bestOf && !checkMatch(done as GameScore[], matchRules).valid) next.push({});
      return next;
    });

  return (
    <div className="grid gap-6">
      {games.map((pick, index) => (
        <GameEntry
          key={index}
          number={games.length > 1 || rules.bestOf > 1 ? index + 1 : undefined}
          pick={pick}
          names={names}
          target={match.target}
          cap={rules.cap}
          winningScore={winningScore}
          score={scores[index]}
          invalid={problem(scores[index])}
          onChange={(change) => update(index, change)}
        />
      ))}

      <p className={cx("text-sm font-medium", check?.valid ? "text-accent" : check ? "text-warn" : "text-muted")}>
        {check?.valid ? `${names[check.winner]} ${names[check.winner].includes(" / ") ? "win" : "wins"}` : check ? check.reason : rulesText(rules, match.target)}
      </p>
      {!online && <p className="-mt-3 text-xs text-muted">You&apos;re offline. The score is saved on this device.</p>}

      <div className="flex gap-2">
        {onCancel && (
          <Button variant="secondary" size="lg" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          size="lg"
          className="flex-1"
          disabled={!check?.valid || saving}
          onClick={async () => {
            setSaving(true);
            await onSave(complete);
            setSaving(false);
          }}
        >
          Save result
        </Button>
      </div>
    </div>
  );
}

/**
 * One game, entered by tapping: who won, then the other side's score (the winner's fills in).
 * "Exact scores" switches to − / + for anything unusual, like a game stopped by a time cap.
 */
type GamePick = { winner?: "a" | "b"; loser?: number; exact?: GameScore };

const scoreOf =
  (winningScore: (loser: number) => number) =>
  (pick: GamePick): GameScore | null => {
    if (pick.exact) return pick.exact;
    if (!pick.winner || pick.loser === undefined) return null;
    const win = winningScore(pick.loser);
    return pick.winner === "a" ? { a: win, b: pick.loser } : { a: pick.loser, b: win };
  };

/** A saved score as taps when it's a normal result; otherwise exact. */
function pickFromScore(game: GameScore, winningScore: (loser: number) => number): GamePick {
  const winner = game.a > game.b ? "a" : "b";
  const loser = Math.min(game.a, game.b);
  return game.a !== game.b && winningScore(loser) === Math.max(game.a, game.b) ? { winner, loser } : { exact: game };
}

function GameEntry({
  number,
  pick,
  names,
  target,
  cap,
  winningScore,
  score,
  invalid,
  onChange,
}: {
  number?: number;
  pick: GamePick;
  names: { a: string; b: string };
  target: number;
  cap?: number;
  winningScore: (loser: number) => number;
  score: GameScore | null;
  invalid?: string;
  onChange: (change: Partial<GamePick>) => void;
}) {
  const [longer, setLonger] = useState(() => pick.loser !== undefined && pick.loser >= target);
  const loserSide = pick.winner === "a" ? "b" : "a";
  // Losing scores up to one short of the target; a longer game goes past it (up to the cap, if there is one).
  const regular = Array.from({ length: target }, (_, i) => i);
  const maxLonger = cap ? cap - 1 : target + 11;
  const extra = Array.from({ length: Math.max(0, maxLonger - target + 1) }, (_, i) => target + i);
  const label = (text: string) => <p className="text-xs font-semibold uppercase tracking-wide text-muted">{text}</p>;

  return (
    <section className="grid gap-3" aria-label={number ? `Game ${number}` : "Score"}>
      <div className="flex items-baseline justify-between gap-3">
        {number ? <h3 className="font-display font-semibold">Game {number}</h3> : <span />}
        {score && (
          <span className="font-display text-2xl font-bold tabular-nums" aria-live="polite">
            {score.a} – {score.b}
          </span>
        )}
      </div>

      {pick.exact ? (
        <>
          {(["a", "b"] as const).map((side) => (
            <div key={side} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{names[side]}</span>
              <Button
                variant="secondary"
                size="lg"
                className="w-14 px-0"
                aria-label={`Lower ${names[side]} score`}
                onClick={() => onChange({ exact: { ...pick.exact!, [side]: Math.max(0, pick.exact![side] - 1) } })}
              >
                <Icon name="minus" />
              </Button>
              <span className="w-12 text-center font-display text-3xl font-semibold tabular-nums" aria-label={`${names[side]} score`}>
                {pick.exact![side]}
              </span>
              <Button
                variant="secondary"
                size="lg"
                className="w-14 px-0"
                aria-label={`Raise ${names[side]} score`}
                onClick={() => onChange({ exact: { ...pick.exact!, [side]: Math.min(99, pick.exact![side] + 1) } })}
              >
                <Icon name="plus" />
              </Button>
            </div>
          ))}
          <button type="button" className="justify-self-start text-sm font-medium text-accent" onClick={() => onChange({ exact: undefined })}>
            Back to quick entry
          </button>
        </>
      ) : (
        <>
          {label("Who won?")}
          <div className="grid gap-2 sm:grid-cols-2">
            {(["a", "b"] as const).map((side) => (
              <button
                key={side}
                type="button"
                aria-pressed={pick.winner === side}
                onClick={() => onChange({ winner: side })}
                className={cx(
                  "min-h-14 rounded-xl border-2 px-4 py-2 text-left font-semibold transition active:scale-[0.99]",
                  pick.winner === side ? "border-accent bg-accent/10" : "border-line bg-surface hover:border-accent/50",
                )}
              >
                {names[side]}
              </button>
            ))}
          </div>

          {pick.winner && (
            <>
              {label(`${names[loserSide]} scored`)}
              <div className="grid grid-cols-6 gap-2">
                {(longer ? extra : regular).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={pick.loser === n}
                    aria-label={`${names[loserSide]} scored ${n}`}
                    onClick={() => onChange({ loser: n })}
                    className={cx(
                      "h-12 rounded-xl border font-display text-lg font-semibold tabular-nums transition active:scale-[0.96]",
                      pick.loser === n ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface hover:border-accent/50",
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {extra.length > 0 && (
                  <button type="button" className="text-sm font-medium text-accent" onClick={() => setLonger((v) => !v)}>
                    {longer ? `Back to 0–${target - 1}` : `Longer game? (${winningScore(target)}–${target} and up)`}
                  </button>
                )}
                <button type="button" className="text-sm font-medium text-muted" onClick={() => onChange({ exact: score ?? { a: 0, b: 0 } })}>
                  Exact scores
                </button>
              </div>
            </>
          )}
        </>
      )}
      {invalid && <p className="text-sm text-warn">{invalid}</p>}
    </section>
  );
}
