"use client";

import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { use, useState } from "react";
import {
  createRng,
  estimateElimination,
  estimateRoundRobin,
  shuffle,
  TRIPLE_ELIM_TARGETS,
  type Estimate,
  type Id,
  type PlayMode,
} from "@picklora/engine";
import { createEvent } from "@/lib/actions";
import { db, type Entry, type Participant, type Session } from "@/lib/data";
import { formatMinutes } from "@/lib/format";
import { levelName } from "@/lib/derive";
import { useMe } from "@/lib/me";
import { useSessionSync } from "@/lib/sync";
import { Button, Card, cx, Field, inputClass, Loading, NotFound, Segmented, TopBar } from "./ui";

type FormatKey = "rr" | "se" | "de" | "te";
const LOSSES: Record<Exclude<FormatKey, "rr">, number> = { se: 1, de: 2, te: 3 };
const DEFAULT_TARGETS: Record<Exclude<FormatKey, "rr">, number[]> = { se: [11], de: [11, 11], te: [...TRIPLE_ELIM_TARGETS] };
const FORMAT_NAMES: Record<FormatKey, string> = { rr: "Round robin", se: "Single elimination", de: "Double elimination", te: "Triple elimination" };

export function EventSetup({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const me = useMe();
  const sync = useSessionSync(sessionId, me?.id);
  const session = useLiveQuery(async () => (await db.sessions.get(sessionId)) ?? null, [sessionId]);
  const participants = useLiveQuery(() => db.participants.where("sessionId").equals(sessionId).sortBy("createdAt"), [sessionId]);
  if (session === null) return ["missing", "locked", "offline", "error"].includes(sync) ? <NotFound what="Session" back={`/app/s/${sessionId}`} /> : <Loading />;
  if (!session || !participants) return <Loading />;
  return <SetupForm session={session} participants={participants} />;
}

/** Fixed doubles teams: balanced by rating (best with weakest) when everyone has one, else random. */
function pairTeams(players: Participant[], seed: string, byRating: boolean): [Participant, Participant][] {
  const rated = byRating && players.every((p) => p.rating !== undefined);
  const order = rated ? [...players].sort((x, y) => y.rating! - x.rating!) : shuffle(players, createRng(seed));
  const teams: [Participant, Participant][] = [];
  if (rated) {
    for (let i = 0; i < Math.floor(order.length / 2); i++) teams.push([order[i], order[order.length - 1 - i]]);
  } else {
    for (let i = 0; i + 1 < order.length; i += 2) teams.push([order[i], order[i + 1]]);
  }
  return teams;
}

function SetupForm({ session, participants }: { session: Session; participants: Participant[] }) {
  const router = useRouter();
  const [format, setFormat] = useState<FormatKey>("rr");
  const [mode, setMode] = useState<PlayMode>("doubles_rotating");
  const [name, setName] = useState("");
  const [excluded, setExcluded] = useState<Set<Id>>(new Set());
  const [shuffleCount, setShuffleCount] = useState(0);
  const [target, setTarget] = useState(11);
  const [targets, setTargets] = useState<number[]>(DEFAULT_TARGETS.te);
  const [winBy, setWinBy] = useState(2);
  const [bestOf, setBestOf] = useState<1 | 3>(1);
  const [rounds, setRounds] = useState(() => Math.min(8, Math.max(1, participants.length - 1)));
  const [saving, setSaving] = useState(false);

  const isElim = format !== "rr";
  const k = isElim ? LOSSES[format] : 1;
  const effectiveMode: PlayMode = isElim && mode === "doubles_rotating" ? "doubles_fixed" : mode;
  const players = participants.filter((p) => !excluded.has(p.id));
  // Deterministic per shuffle, so teams stay put between renders. The first pairing is rating-balanced in DUPR sessions.
  const teams = effectiveMode === "doubles_fixed" ? pairTeams(players, `teams-${shuffleCount}`, session.isDupr && shuffleCount === 0) : [];
  const leftOut = effectiveMode === "doubles_fixed" && players.length % 2 === 1;

  const entries: Entry[] =
    effectiveMode === "doubles_fixed"
      ? teams.map(([a, b]) => ({ id: `${a.id}+${b.id}`, name: `${a.name} / ${b.name}`, participantIds: [a.id, b.id] }))
      : players.map((p) => ({ id: p.id, name: p.name, participantIds: [p.id] }));
  const minimum = effectiveMode === "doubles_rotating" ? 4 : 2;
  const enough = effectiveMode === "doubles_rotating" ? players.length >= 4 : entries.length >= 2;

  const gamesPerMatch = bestOf === 1 ? 1 : 2.5;
  let estimate: Estimate | null = null;
  if (enough) {
    estimate = isElim
      ? estimateElimination(entries.length, k, targets.slice(0, k), { courts: session.courts, gamesPerMatch })
      : estimateRoundRobin(effectiveMode, entries.length, target, {
          courts: session.courts,
          gamesPerMatch,
          rounds: effectiveMode === "doubles_rotating" ? rounds : undefined,
        });
  }

  const chooseFormat = (next: FormatKey) => {
    setFormat(next);
    if (next !== "rr") setTargets(DEFAULT_TARGETS[next]);
  };

  return (
    <>
      <TopBar back={`/app/s/${session.id}`} title="New event" subtitle={session.name} />
      <form
        className="grid gap-6"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!enough || saving) return;
          setSaving(true);
          const id = await createEvent({
            sessionId: session.id,
            name: name.trim() || FORMAT_NAMES[format],
            format: isElim ? "elimination" : "round_robin",
            mode: effectiveMode,
            k,
            rules: { target: isElim ? targets[0] : target, winBy, bestOf },
            targets: isElim ? targets.slice(0, k) : [target],
            rounds: effectiveMode === "doubles_rotating" ? rounds : undefined,
            entries,
            excludeWithdrawn: false,
          });
          // This page stays mounted after navigating away; start fresh for the next event.
          setName("");
          setExcluded(new Set());
          setShuffleCount(0);
          setSaving(false);
          router.replace(`/app/s/${session.id}/e/${id}`);
        }}
      >
        <Field label="Format">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(FORMAT_NAMES) as FormatKey[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={format === key}
                onClick={() => chooseFormat(key)}
                className={cx(
                  "rounded-xl border px-3 py-3 text-left text-sm font-semibold transition",
                  format === key ? "border-accent bg-accent/10 text-ink" : "border-line bg-surface text-muted hover:text-ink",
                )}
              >
                {FORMAT_NAMES[key]}
                <span className="block text-xs font-normal text-muted">
                  {key === "rr" ? "Everyone plays everyone" : `Out after ${LOSSES[key]} ${LOSSES[key] === 1 ? "loss" : "losses"}`}
                </span>
              </button>
            ))}
          </div>
        </Field>

        <Field label="Play">
          <Segmented
            value={effectiveMode}
            onChange={setMode}
            options={[
              { value: "singles", label: "Singles" },
              { value: "doubles_fixed", label: "Doubles" },
              { value: "doubles_rotating", label: "Rotating", disabled: isElim },
            ]}
          />
        </Field>

        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={FORMAT_NAMES[format]} maxLength={60} />
        </Field>

        <section className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
              Players · {players.length} of {participants.length}
            </span>
            {effectiveMode === "doubles_fixed" && players.length >= 2 && (
              <Button size="sm" variant="ghost" onClick={() => setShuffleCount((n) => n + 1)}>
                Shuffle teams
              </Button>
            )}
          </div>
          <Card className="divide-y divide-line">
            {participants.map((p) => (
              <label key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-[var(--accent)]"
                  checked={!excluded.has(p.id)}
                  onChange={() =>
                    setExcluded((prev) => {
                      const next = new Set(prev);
                      if (next.has(p.id)) next.delete(p.id);
                      else next.add(p.id);
                      return next;
                    })
                  }
                />
                <span className="flex-1">{p.name}</span>
                {session.isDupr && <span className="tabular-nums text-muted">{p.rating ?? "–"}</span>}
              </label>
            ))}
          </Card>
          {effectiveMode === "doubles_fixed" && teams.length > 0 && (
            <Card className="p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                Teams{session.isDupr && shuffleCount === 0 ? " · balanced by rating" : ""}
              </p>
              <ol className="grid gap-1 text-sm">
                {teams.map(([a, b], i) => (
                  <li key={`${a.id}${b.id}`}>
                    <span className="mr-2 text-muted tabular-nums">{i + 1}.</span>
                    {a.name} / {b.name}
                  </li>
                ))}
              </ol>
              {leftOut && <p className="mt-2 text-xs text-warn">Odd number of players: one is left out. Untick someone or add a player.</p>}
            </Card>
          )}
          {!enough && <p className="text-xs text-warn">Needs at least {minimum} {effectiveMode === "doubles_fixed" ? "teams" : "players"}.</p>}
        </section>

        {effectiveMode === "doubles_rotating" && (
          <Field label="Rounds" hint="New partners every round. You can add rounds later.">
            <input className={inputClass} type="number" min={1} max={30} value={rounds} onChange={(e) => setRounds(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
          </Field>
        )}

        <section className="grid gap-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">Scoring</span>
          {isElim ? (
            targets.slice(0, k).map((value, level) => (
              <div key={level} className="grid grid-cols-[7rem_1fr] items-center gap-3">
                <span className="text-sm">
                  {levelName(level, k)}
                  <span className="block text-xs text-muted">
                    {level} {level === 1 ? "loss" : "losses"}
                  </span>
                </span>
                <Segmented
                  value={value}
                  onChange={(v) => setTargets((prev) => prev.map((t, i) => (i === level ? v : t)))}
                  options={[11, 15, 21].map((n) => ({ value: n, label: `to ${n}` }))}
                />
              </div>
            ))
          ) : (
            <div className="grid grid-cols-[7rem_1fr] items-center gap-3">
              <span className="text-sm">Game to</span>
              <Segmented value={target} onChange={setTarget} options={[11, 15, 21].map((n) => ({ value: n, label: String(n) }))} />
            </div>
          )}
          <div className="grid grid-cols-[7rem_1fr] items-center gap-3">
            <span className="text-sm">Win by</span>
            <Segmented value={winBy} onChange={setWinBy} options={[1, 2].map((n) => ({ value: n, label: String(n) }))} />
          </div>
          <div className="grid grid-cols-[7rem_1fr] items-center gap-3">
            <span className="text-sm">Match</span>
            <Segmented
              value={bestOf}
              onChange={setBestOf}
              options={[
                { value: 1, label: "1 game" },
                { value: 3, label: "Best of 3" },
              ]}
            />
          </div>
          {isElim && k > 1 && <p className="text-xs text-muted">When teams with different losses meet, the game length of the team with more losses applies.</p>}
        </section>

        {estimate && (
          <Card className="bg-surface-2 p-4 text-sm">
            <span className="font-semibold">
              {estimate.minMatches === estimate.maxMatches ? estimate.minMatches : `${estimate.minMatches}–${estimate.maxMatches}`} matches
            </span>
            <span className="text-muted">
              {" "}
              · about {formatMinutes(estimate.minMinutes)}
              {estimate.maxMinutes !== estimate.minMinutes && `–${formatMinutes(estimate.maxMinutes)}`} on {session.courts}{" "}
              {session.courts === 1 ? "court" : "courts"}
            </span>
          </Card>
        )}

        <Button type="submit" size="lg" disabled={!enough || saving}>
          {isElim ? "Seed & start" : "Generate schedule"}
        </Button>
      </form>
    </>
  );
}
