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
  const needed = Math.ceil(rules.bestOf / 2);
  const [games, setGames] = useState<GameScore[]>(() => initial ?? Array.from({ length: needed }, () => ({ a: 0, b: 0 })));
  const [saving, setSaving] = useState(false);
  const matchRules = { ...rules, target: match.target };
  const check = checkMatch(games, matchRules);
  const touched = games.some((g) => g.a || g.b);
  const canAddGame = !check.valid && games.length < rules.bestOf && games.every((g) => checkGame(g, matchRules).valid);
  const names = { a: sideName(view, match.sideA), b: sideName(view, match.sideB) };

  const set = (index: number, side: "a" | "b", value: number) =>
    setGames((current) => current.map((g, i) => (i === index ? { ...g, [side]: Math.max(0, Math.min(99, value)) } : g)));
  /** Fill in the winning score given the loser's score. */
  const win = (index: number, side: "a" | "b") => {
    const other = games[index][side === "a" ? "b" : "a"];
    const score = Math.max(match.target, other + rules.winBy);
    set(index, side, rules.cap ? Math.min(rules.cap, score) : score);
  };

  return (
    <div className="grid gap-5">
      {games.map((game, index) => (
        <div key={index} className="grid gap-3">
          {games.length > 1 && <p className="text-xs font-semibold uppercase tracking-wide text-muted">Game {index + 1}</p>}
          {(["a", "b"] as const).map((side) => (
            <div key={side} className="grid gap-1.5">
              <span className="truncate text-sm font-medium">{names[side]}</span>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="lg" className="w-14 px-0" aria-label={`Lower ${names[side]} score`} onClick={() => set(index, side, game[side] - 1)}>
                  <Icon name="minus" />
                </Button>
                <input
                  value={String(game[side])}
                  inputMode="numeric"
                  aria-label={`${names[side]} score`}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(index, side, Number(e.target.value.replace(/\D/g, "")) || 0)}
                  className="h-14 w-20 rounded-xl border border-line bg-surface text-center font-display text-3xl font-semibold tabular-nums outline-none focus:border-accent"
                />
                <Button variant="secondary" size="lg" className="w-14 px-0" aria-label={`Raise ${names[side]} score`} onClick={() => set(index, side, game[side] + 1)}>
                  <Icon name="plus" />
                </Button>
                <Button variant="ghost" size="lg" className="ml-auto px-3" onClick={() => win(index, side)}>
                  Won
                </Button>
              </div>
            </div>
          ))}
        </div>
      ))}

      {canAddGame && (
        <Button variant="secondary" onClick={() => setGames((current) => [...current, { a: 0, b: 0 }])}>
          Add game {games.length + 1}
        </Button>
      )}

      <p className={cx("text-sm font-medium", check.valid ? "text-accent" : touched ? "text-warn" : "text-muted")}>
        {check.valid ? `${names[check.winner]} win` : touched ? check.reason : rulesText(rules, match.target)}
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
          disabled={!check.valid || saving}
          onClick={async () => {
            setSaving(true);
            await onSave(games);
            setSaving(false);
          }}
        >
          Save result
        </Button>
      </div>
    </div>
  );
}
