"use client";

import { useState } from "react";
import type { Id } from "@picklora/engine";
import { applyReschedule, planReschedule, remainingRounds, setWithdrawn } from "@/lib/actions";
import type { Entry, EventData } from "@/lib/data";
import type { EventView } from "@/lib/derive";
import { Button, Card, cx, Field, inputClass, Sheet } from "./ui";

export function RosterSheet({ open, onClose, data, view }: { open: boolean; onClose: () => void; data: EventData; view: EventView }) {
  return (
    <Sheet open={open} onClose={onClose} title={data.event.mode === "doubles_fixed" ? "Teams" : "Players"}>
      {open &&
        (data.event.format === "round_robin" ? (
          <RoundRobinRoster data={data} view={view} onDone={onClose} />
        ) : (
          <EliminationRoster data={data} view={view} />
        ))}
    </Sheet>
  );
}

function RoundRobinRoster({ data, view, onDone }: { data: EventData; view: EventView; onDone: () => void }) {
  const { event, participants } = data;
  const initiallyActive = event.entries.map((e) => e.id).filter((id) => !event.withdrawn.includes(id));
  const [active, setActive] = useState<Set<Id>>(() => new Set(initiallyActive));
  const [added, setAdded] = useState<Entry[]>([]);
  const [rounds, setRounds] = useState(() => remainingRounds(view));
  const [pick, setPick] = useState<[string, string]>(["", ""]);
  const [saving, setSaving] = useState(false);

  const rotating = event.mode === "doubles_rotating";
  const allEntries = [...event.entries, ...added];
  const activeIds = allEntries.map((e) => e.id).filter((id) => active.has(id));
  const taken = new Set(allEntries.flatMap((e) => e.participantIds));
  const available = participants.filter((p) => !taken.has(p.id));
  const enough = activeIds.length >= (rotating ? 4 : 2);
  const plan = enough ? planReschedule(data, view, activeIds, added, rounds) : null;
  const newMatches = plan?.added.reduce((total, round) => total + round.matches.length, 0) ?? 0;

  const toggle = (id: Id) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const addEntry = (entry: Entry) => {
    setAdded((prev) => [...prev, entry]);
    setActive((prev) => new Set(prev).add(entry.id));
  };
  const nameOf = (id: string) => participants.find((p) => p.id === id)?.name ?? "";

  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted">
        Withdraw or add {event.mode === "doubles_fixed" ? "teams" : "players"}, then reschedule. Played and on-court matches are never changed.
      </p>

      <Card className="divide-y divide-line">
        {allEntries.map((entry) => {
          const isActive = active.has(entry.id);
          const isNew = added.some((e) => e.id === entry.id);
          return (
            <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className={cx("min-w-0 flex-1 truncate", !isActive && "text-muted line-through")}>{entry.name}</span>
              {isNew ? (
                <Button size="sm" variant="ghost" onClick={() => setAdded((prev) => prev.filter((e) => e.id !== entry.id))}>
                  Undo add
                </Button>
              ) : (
                <Button size="sm" variant={isActive ? "danger" : "secondary"} onClick={() => toggle(entry.id)}>
                  {isActive ? "Withdraw" : "Bring back"}
                </Button>
              )}
            </div>
          );
        })}
      </Card>

      {available.length > 0 && (
        <Field label={event.mode === "doubles_fixed" ? "Add a team" : "Add a player"} hint="Add new people on the session page first.">
          {event.mode === "doubles_fixed" ? (
            <div className="flex gap-2">
              {[0, 1].map((slot) => (
                <select
                  key={slot}
                  className={inputClass}
                  value={pick[slot]}
                  onChange={(e) => setPick((prev) => (slot === 0 ? [e.target.value, prev[1]] : [prev[0], e.target.value]))}
                >
                  <option value="">Player {slot + 1}</option>
                  {available
                    .filter((p) => p.id !== pick[1 - slot])
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              ))}
              <Button
                disabled={!pick[0] || !pick[1]}
                onClick={() => {
                  addEntry({ id: `${pick[0]}+${pick[1]}`, name: `${nameOf(pick[0])} / ${nameOf(pick[1])}`, participantIds: [...pick] });
                  setPick(["", ""]);
                }}
              >
                Add
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {available.map((p) => (
                <Button key={p.id} size="sm" variant="secondary" onClick={() => addEntry({ id: p.id, name: p.name, participantIds: [p.id] })}>
                  + {p.name}
                </Button>
              ))}
            </div>
          )}
        </Field>
      )}

      {rotating && (
        <Field label="Rounds to schedule">
          <input className={inputClass} type="number" min={1} max={30} value={rounds} onChange={(e) => setRounds(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
        </Field>
      )}

      {plan ? (
        <Card className="grid gap-1 bg-surface-2 p-4 text-sm">
          <span>
            <strong>{plan.kept.length}</strong> played or on court: kept
          </span>
          <span>
            <strong>{plan.removed.length}</strong> unplayed: removed
          </span>
          <span>
            <strong>{newMatches}</strong> new matches{rotating ? "" : ", no repeat pairings"}
          </span>
          <span className="text-muted">
            Games each after: {plan.gamesRange[0] === plan.gamesRange[1] ? plan.gamesRange[0] : `${plan.gamesRange[0]}–${plan.gamesRange[1]}`}
          </span>
        </Card>
      ) : (
        <p className="text-sm text-warn">Needs at least {rotating ? 4 : 2} active {event.mode === "doubles_fixed" ? "teams" : "players"}.</p>
      )}

      <Button
        size="lg"
        disabled={!plan || saving}
        onClick={async () => {
          if (!plan) return;
          setSaving(true);
          await applyReschedule(event.id, plan);
          onDone();
        }}
      >
        Apply reschedule
      </Button>
    </div>
  );
}

function EliminationRoster({ data, view }: { data: EventData; view: EventView }) {
  const { event } = data;
  const [confirming, setConfirming] = useState<Id | null>(null);
  const out = new Set(view.elimination?.rows.filter((row) => row.out).map((row) => row.entryId));

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">A withdrawn {event.mode === "doubles_fixed" ? "team" : "player"} forfeits every match they haven&apos;t played. New entries can&apos;t join a bracket once it has started.</p>
      <Card className="divide-y divide-line">
        {event.entries.map((entry) => {
          const withdrawn = event.withdrawn.includes(entry.id);
          return (
            <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className={cx("min-w-0 flex-1 truncate", withdrawn && "text-muted line-through")}>{entry.name}</span>
              {withdrawn ? (
                <Button size="sm" variant="ghost" onClick={() => setWithdrawn(event.id, event.withdrawn.filter((id) => id !== entry.id))}>
                  Undo
                </Button>
              ) : out.has(entry.id) ? (
                <span className="text-xs text-muted">Out</span>
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (confirming !== entry.id) return setConfirming(entry.id);
                    setConfirming(null);
                    setWithdrawn(event.id, [...event.withdrawn, entry.id]);
                  }}
                >
                  {confirming === entry.id ? "Confirm forfeit" : "Withdraw"}
                </Button>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
