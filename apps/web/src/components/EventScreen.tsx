"use client";

import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { use, useMemo, useState } from "react";
import type { Id } from "@picklora/engine";
import { deleteEvent } from "@/lib/actions";
import { db, loadEventData, type EventData } from "@/lib/data";
import { byPriority, deriveEvent, levelName, type EventView } from "@/lib/derive";
import { formatLabel, MODE_LABEL } from "@/lib/format";
import { useMe } from "@/lib/me";
import { useSessionSync, type SyncStatus } from "@/lib/sync";
import { MatchCard, MatchRow } from "./matches";
import { MatchSheet } from "./MatchSheet";
import { RosterSheet } from "./RosterSheet";
import { SyncBadge } from "./SyncBadge";
import { Badge, Button, Card, cx, Icon, Loading, NotFound, Segmented, TopBar } from "./ui";

export function EventScreen({ params }: { params: Promise<{ sessionId: string; eventId: string }> }) {
  const { sessionId, eventId } = use(params);
  const me = useMe();
  const sync = useSessionSync(sessionId, me?.id);
  const data = useLiveQuery(async () => (await loadEventData(eventId)) ?? null, [eventId]);
  // A locked private session sends people back to its page, which asks for the code.
  if (data === null) return ["synced", "missing", "locked", "offline", "error"].includes(sync) ? <NotFound what="Event" back={`/app/s/${sessionId}`} /> : <Loading />;
  if (!data) return <Loading />;
  return <EventBody data={data} sync={sync} />;
}

type Tab = "courts" | "schedule" | "standings";

function EventBody({ data, sync }: { data: EventData; sync: SyncStatus }) {
  const me = useMe();
  const router = useRouter();
  const view = useMemo(() => deriveEvent(data), [data]);
  const [tab, setTab] = useState<Tab>("courts");
  const [openId, setOpenId] = useState<Id | null>(null);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterKey, setRosterKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { event, session } = data;
  const isOrganizer = session.createdBy === me?.id;
  const isElim = event.format === "elimination";
  const attention = view.matches.filter((m) => m.flag === "conflict").length;
  const champion = view.elimination?.champion;

  return (
    <>
      <TopBar
        back={`/app/s/${session.id}`}
        title={event.name}
        subtitle={`${formatLabel(event)} · ${MODE_LABEL[event.mode]} · ${view.played}/${view.total} played`}
        right={
          isOrganizer && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setRosterKey((key) => key + 1);
                setRosterOpen(true);
              }}
            >
              <Icon name="users" className="size-4" />
              {event.mode === "doubles_fixed" ? "Teams" : "Players"}
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SyncBadge status={sync} />
        {attention > 0 && (
          <button type="button" onClick={() => setTab("schedule")}>
            <Badge tone="warn">
              <Icon name="alert" className="size-3.5" /> {attention} {attention === 1 ? "match needs" : "matches need"} attention
            </Badge>
          </button>
        )}
      </div>

      {champion && (
        <Card className="mb-4 flex items-center gap-3 border-ball bg-ball/25 p-4">
          <Icon name="trophy" className="size-7 text-accent" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Champion</p>
            <p className="font-display text-xl font-semibold">{view.nameOf(champion)}</p>
          </div>
        </Card>
      )}

      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "courts", label: "Courts" },
            { value: "schedule", label: isElim ? "Bracket" : "Schedule" },
            { value: "standings", label: "Standings" },
          ]}
        />
      </div>

      {tab === "courts" && <CourtsTab data={data} view={view} onOpen={setOpenId} />}
      {tab === "schedule" && (isElim ? <BracketTab data={data} view={view} onOpen={setOpenId} /> : <ScheduleTab view={view} onOpen={setOpenId} />)}
      {tab === "standings" && <StandingsTab data={data} view={view} isOrganizer={isOrganizer} />}

      {isOrganizer && (
        <div className="mt-12 border-t border-line pt-6">
          <Button
            variant="danger"
            onClick={async () => {
              if (!confirmDelete) return setConfirmDelete(true);
              await deleteEvent(event.id);
              router.replace(`/app/s/${session.id}`);
            }}
          >
            {confirmDelete ? "Tap again to delete this event and its scores" : "Delete event"}
          </Button>
        </div>
      )}

      <MatchSheet match={view.matches.find((m) => m.id === openId)} data={data} view={view} isOrganizer={isOrganizer} onClose={() => setOpenId(null)} />
      <RosterSheet key={rosterKey} open={rosterOpen} onClose={() => setRosterOpen(false)} data={data} view={view} />
    </>
  );
}

function CourtsTab({ data, view, onOpen }: { data: EventData; view: EventView; onOpen: (id: Id) => void }) {
  const courts = Array.from({ length: data.session.courts }, (_, i) => i + 1);
  const ready = view.matches.filter((m) => m.state === "ready").sort(byPriority);
  const finished = view.total > 0 && view.played === view.total;

  return (
    <div className="grid gap-3">
      {finished && !view.elimination && (
        <Card className="p-4 text-sm">
          All matches played. See <strong>Standings</strong>, or add rounds from <strong>Players</strong>.
        </Card>
      )}
      {/* Tablets courtside: courts side by side. */}
      <div className="grid gap-3 sm:grid-cols-2">
        {courts.map((court) => {
          const match = view.matches.find((m) => m.state === "on_court" && m.court === court);
          if (match) return <MatchCard key={court} match={match} view={view} onOpen={onOpen} />;
          const elsewhere = data.courts.some((slot) => slot.court === court && slot.eventId !== data.event.id);
          return (
            <div key={court} className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-4 text-sm text-muted">
              <span className="rounded-md bg-surface-2 px-2 py-1 text-xs font-bold">Court {court}</span>
              {elsewhere ? "In use by another event" : finished ? "Free" : "Open: waiting for players"}
            </div>
          );
        })}
      </div>
      {ready.length > 0 && (
        <section className="mt-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Up next</h2>
          <Card className="divide-y divide-line overflow-hidden">
            {ready.slice(0, 8).map((match) => (
              <MatchRow key={match.id} match={match} view={view} onOpen={onOpen} />
            ))}
          </Card>
          {ready.length > 8 && <p className="mt-2 text-xs text-muted">+{ready.length - 8} more in the schedule</p>}
        </section>
      )}
    </div>
  );
}

function groupByRound<T extends { round: number }>(items: T[]): [number, T[]][] {
  const groups = new Map<number, T[]>();
  for (const item of items) groups.set(item.round, [...(groups.get(item.round) ?? []), item]);
  return [...groups.entries()].sort(([x], [y]) => x - y);
}

function ScheduleTab({ view, onOpen }: { view: EventView; onOpen: (id: Id) => void }) {
  const [showRemoved, setShowRemoved] = useState(false);
  const removed = view.matches.filter((m) => m.state === "cancelled");
  const visible = view.matches.filter((m) => showRemoved || m.state !== "cancelled" || m.flag);

  return (
    <div className="grid gap-5">
      {groupByRound(visible).map(([round, matches]) => (
        <section key={round}>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Round {round}</h2>
          <Card className="divide-y divide-line overflow-hidden">
            {matches.map((match) => (
              <MatchRow key={match.id} match={match} view={view} onOpen={onOpen} />
            ))}
          </Card>
        </section>
      ))}
      {removed.length > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setShowRemoved((v) => !v)}>
          {showRemoved ? "Hide" : "Show"} {removed.length} removed by reschedule
        </Button>
      )}
    </div>
  );
}

function BracketTab({ data, view, onOpen }: { data: EventData; view: EventView; onOpen: (id: Id) => void }) {
  const k = data.event.k;
  const [level, setLevel] = useState<number>(0);
  const finals = level === k;
  const matches = view.matches.filter((m) => (finals ? m.finals : !m.finals && m.level === level) && !(m.state === "auto" && !m.note));
  const levels = [
    ...Array.from({ length: k }, (_, i) => ({ value: i, label: levelName(i, k) })),
    ...(k > 1 ? [{ value: k, label: "Finals" }] : []),
  ];

  return (
    <div className="grid gap-4">
      {levels.length > 1 && <Segmented value={level} onChange={setLevel} options={levels} />}
      {finals && matches.length === 0 && <Card className="p-4 text-sm text-muted">Finals start once every bracket has a winner.</Card>}
      {groupByRound(matches).map(([round, list]) => (
        <section key={round}>
          <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
            <span className={cx("size-2 rounded-full", finals ? "bg-lvl-f" : ["bg-lvl-0", "bg-lvl-1", "bg-lvl-2"][level])} />
            {finals ? `Final ${round}` : `Round ${round}`} · to {list[0].target}
          </h2>
          <Card className="divide-y divide-line overflow-hidden">
            {list.map((match) => (
              <MatchRow key={match.id} match={match} view={view} onOpen={onOpen} />
            ))}
          </Card>
        </section>
      ))}
    </div>
  );
}

function StandingsTab({ data, view, isOrganizer }: { data: EventData; view: EventView; isOrganizer: boolean }) {
  const { event } = data;
  const withdrawn = new Set(event.withdrawn);

  if (view.elimination) {
    const { rows, champion } = view.elimination;
    return (
      <Card className="divide-y divide-line">
        {rows.map((row, i) => (
          <div key={row.entryId} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span className="w-6 text-muted tabular-nums">{i + 1}</span>
            <span className={cx("min-w-0 flex-1 truncate", row.out && "text-muted")}>{view.nameOf(row.entryId)}</span>
            <span className="tabular-nums text-muted">
              {row.wins}–{row.losses}
            </span>
            <span className="w-20 text-right">
              {row.entryId === champion ? (
                <Badge tone="ball">Champion</Badge>
              ) : withdrawn.has(row.entryId) ? (
                <Badge>Withdrawn</Badge>
              ) : row.out ? (
                <span className="text-xs text-muted">Out</span>
              ) : (
                <Badge tone="accent">Alive</Badge>
              )}
            </span>
          </div>
        ))}
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-2.5 font-semibold">#</th>
              <th className="py-2.5 font-semibold">{event.mode === "doubles_fixed" ? "Team" : "Player"}</th>
              <th className="px-2 py-2.5 text-right font-semibold">W–L</th>
              <th className="px-2 py-2.5 text-right font-semibold">Win%</th>
              <th className="px-4 py-2.5 text-right font-semibold">+/−</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {view.standings.map((row, i) => (
              <tr key={row.entryId}>
                <td className="px-4 py-2.5 text-muted tabular-nums">{i + 1}</td>
                <td className="max-w-[10rem] truncate py-2.5">
                  {view.nameOf(row.entryId)}
                  {withdrawn.has(row.entryId) && <span className="ml-2 text-xs text-muted">withdrawn</span>}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {row.wins}–{row.losses}
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums">{row.played ? Math.round(row.winPct * 100) : "–"}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{row.played ? `${row.diffPerMatch > 0 ? "+" : ""}${row.diffPerMatch.toFixed(1)}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Ranked by win %, then points +/− per match, then head-to-head, then points scored.</p>
      {isOrganizer && event.withdrawn.length > 0 && (
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-[var(--accent)]"
            checked={event.excludeWithdrawn}
            onChange={(e) => db.events.update(event.id, { excludeWithdrawn: e.target.checked })}
          />
          Don&apos;t count results against withdrawn players
        </label>
      )}
    </div>
  );
}
