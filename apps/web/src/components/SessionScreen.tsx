"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { use, useEffect, useState } from "react";
import { addGroupToSession, addParticipant, removeParticipant, updateParticipant } from "@/lib/actions";
import { db, type EventRecord, type Participant, type Session } from "@/lib/data";
import { formatLabel, formatWhen, MODE_LABEL } from "@/lib/format";
import { useMe } from "@/lib/me";
import { useSessionSync, type SyncStatus } from "@/lib/sync";
import { createGroup, fetchMyGroups, ownerLabel, SameGroupError, setGroupMembers, type Group } from "@/lib/groups";
import { JoinCodeForm } from "./JoinCode";
import { PlayerIcon } from "./PlayerIcon";
import { SameGroupWarning } from "./SameGroupWarning";
import { SyncBadge } from "./SyncBadge";
import { Badge, Button, ButtonLink, Card, cx, Icon, inputClass, Loading, NotFound, Segmented, Sheet, TopBar } from "./ui";

export function SessionScreen({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const me = useMe();
  const sync = useSessionSync(sessionId, me?.id);
  const session = useLiveQuery(async () => (await db.sessions.get(sessionId)) ?? null, [sessionId]);
  const participants = useLiveQuery(() => db.participants.where("sessionId").equals(sessionId).sortBy("createdAt"), [sessionId]);
  const events = useLiveQuery(() => db.events.where("sessionId").equals(sessionId).sortBy("createdAt"), [sessionId]);

  // Not on this device yet: wait for the server before calling it missing (e.g. opening a shared link).
  if (session === null) {
    if (sync === "locked") return <LockedSession />;
    return ["missing", "offline", "error"].includes(sync) ? <NotFound what="Session" back="/app" /> : <Loading />;
  }
  if (!session || !participants || !events) return <Loading />;
  return <SessionView session={session} participants={participants} events={events} sync={sync} />;
}

/** A private session's link without its code: ask for the code. Joining pulls the session in and this screen re-renders. */
function LockedSession() {
  return (
    <>
      <TopBar back="/app" title="Private session" />
      <Card className="grid gap-4 p-5">
        <p className="text-sm text-muted">This session is private. Enter the 4-character code from the organizer to open it.</p>
        <JoinCodeForm onJoined={() => {}} autoFocus />
      </Card>
    </>
  );
}

function SessionView({ session, participants, events, sync }: { session: Session; participants: Participant[]; events: EventRecord[]; sync: SyncStatus }) {
  const me = useMe();
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [sheet, setSheet] = useState<"add-group" | "save-group" | null>(null);
  const isOrganizer = session.createdBy === me?.id;
  const amIn = participants.some((p) => p.userId === me?.id);
  const inEvents = new Set(events.flatMap((e) => e.entries.flatMap((entry) => entry.participantIds)));
  const isPrivate = session.visibility !== "public";
  // Anyone playing can add people (one by one or a whole group); organizers manage everyone.
  const canAdd = isOrganizer || amIn;

  const flash = (what: "link" | "code") => {
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  };
  const share = async () => {
    // Private sessions share the join link, which carries the code, so one tap gets friends in.
    const url =
      isPrivate && session.joinCode ? `${window.location.origin}/app/j/${session.joinCode}` : `${window.location.origin}/app/s/${session.id}`;
    const text = isPrivate && session.joinCode ? `Join ${session.name} on Picklora. Code: ${session.joinCode}` : `Join ${session.name} on Picklora`;
    if (navigator.share) {
      await navigator.share({ title: session.name, text, url }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      flash("link");
    }
  };

  return (
    <>
      <TopBar
        back="/app"
        title={session.name}
        subtitle={`${formatWhen(session.startsAt)}${session.venue ? ` · ${session.venue}` : ""}`}
        right={
          <Button size="sm" variant="secondary" onClick={share}>
            {copied === "link" ? "Copied" : "Share"}
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <SyncBadge status={sync} />
        {session.isDupr && <Badge tone="accent">DUPR</Badge>}
        {isOrganizer && <Badge>Organizer</Badge>}
      </div>

      <Card className="mb-8 flex flex-wrap items-center gap-4 p-4">
        {isPrivate ? (
          <button
            type="button"
            className="text-left"
            disabled={!session.joinCode}
            onClick={async () => {
              await navigator.clipboard.writeText(session.joinCode!);
              flash("code");
            }}
          >
            <span className="block text-xs font-semibold uppercase tracking-wide text-muted">{copied === "code" ? "Code copied" : "Join code"}</span>
            <span className="font-display text-3xl font-bold tracking-[0.25em] tabular-nums">{session.joinCode ?? "····"}</span>
            {!session.joinCode && <span className="block text-xs text-muted">Appears once synced</span>}
          </button>
        ) : (
          <p className="text-sm text-muted">
            <strong className="text-ink">Public.</strong> Anyone signed in can find and join it.
          </p>
        )}
        {isOrganizer && (
          <div className="ml-auto w-44">
            <Segmented
              label="Who can join"
              value={isPrivate ? "private" : "public"}
              onChange={(visibility) => db.sessions.update(session.id, { visibility })}
              options={[
                { value: "private", label: "Private" },
                { value: "public", label: "Public" },
              ]}
            />
          </div>
        )}
      </Card>

      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Events</h2>
          {isOrganizer && (
            <ButtonLink href={`/app/s/${session.id}/new-event`} size="sm" variant={events.length ? "secondary" : "primary"}>
              <Icon name="plus" className="size-4" /> New event
            </ButtonLink>
          )}
        </div>
        {events.length === 0 ? (
          <Card className="p-5 text-sm text-muted">
            {participants.length < 2
              ? "Add at least two players, then create an event: round robin or a bracket."
              : "No events yet. Create one to generate the schedule."}
          </Card>
        ) : (
          <div className="grid gap-2">
            {events.map((event) => (
              <Link key={event.id} href={`/app/s/${session.id}/e/${event.id}`}>
                <Card className="flex items-center gap-4 p-4 transition hover:border-accent/50">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-display font-semibold">{event.name}</h3>
                    <p className="text-sm text-muted">
                      {formatLabel(event)} · {MODE_LABEL[event.mode]} · {event.entries.length} {event.mode === "doubles_fixed" ? "teams" : "players"}
                    </p>
                  </div>
                  <Icon name="chevron" className="size-5 text-muted" />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">
            Players <span className="text-muted">{participants.length}</span>
          </h2>
          {me && !amIn && (
            <Button size="sm" variant="ball" onClick={() => addParticipant(session.id, me.name, me.id, undefined, me.id)}>
              Join session
            </Button>
          )}
        </div>
        {me && canAdd && (
          <>
            <AddPlayer session={session} addedBy={me.id} />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setSheet("add-group")}>
                <Icon name="users" className="size-4" /> Add a group
              </Button>
              {participants.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setSheet("save-group")}>
                  Save players as a group
                </Button>
              )}
            </div>
          </>
        )}
        <Card className="mt-3 divide-y divide-line">
          {participants.length === 0 && <p className="p-4 text-sm text-muted">No players yet.</p>}
          {participants.map((p) => (
            <PlayerRow
              key={p.id}
              participant={p}
              session={session}
              canEdit={isOrganizer || p.userId === me?.id}
              canRemove={isOrganizer || p.userId === me?.id || (!!me && p.addedBy === me.id)}
              locked={inEvents.has(p.id)}
              onClaim={me && !amIn && !p.userId ? () => updateParticipant(p.id, { userId: me.id }) : undefined}
            />
          ))}
        </Card>
      </section>
      {me && (
        <>
          <AddGroupSheet open={sheet === "add-group"} onClose={() => setSheet(null)} sessionId={session.id} myId={me.id} />
          <SaveGroupSheet open={sheet === "save-group"} onClose={() => setSheet(null)} participants={participants} myId={me.id} />
        </>
      )}
    </>
  );
}

function AddPlayer({ session, addedBy }: { session: Session; addedBy: string }) {
  const [name, setName] = useState("");
  const [rating, setRating] = useState("");
  const parsed = parseRating(rating);
  return (
    <form
      className="flex gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || parsed === null) return;
        await addParticipant(session.id, name.trim(), addedBy, parsed);
        setName("");
        setRating("");
      }}
    >
      <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add player or guest" maxLength={40} aria-label="Player name" />
      {session.isDupr && (
        <input
          className={`${inputClass} w-24`}
          value={rating}
          onChange={(e) => setRating(e.target.value)}
          inputMode="decimal"
          placeholder="DUPR"
          aria-label="DUPR rating"
          aria-invalid={parsed === null}
        />
      )}
      <Button type="submit" disabled={!name.trim() || parsed === null} aria-label="Add player">
        <Icon name="plus" />
      </Button>
    </form>
  );
}

/** undefined: left blank. null: not a valid DUPR rating. */
function parseRating(value: string): number | undefined | null {
  if (!value.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 8 ? Math.round(n * 1000) / 1000 : null;
}

function PlayerRow({
  participant,
  session,
  canEdit,
  canRemove,
  locked,
  onClaim,
}: {
  participant: Participant;
  session: Session;
  canEdit: boolean;
  canRemove: boolean;
  locked: boolean;
  /** Offered to someone who opened the link and was already added as a guest. */
  onClaim?: () => void;
}) {
  const [rating, setRating] = useState(participant.rating?.toString() ?? "");
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <PlayerIcon seed={participant.userId ?? participant.name} />
      <span className="min-w-0 flex-1 truncate font-medium">
        {participant.name}
        {!participant.userId && <span className="ml-2 text-xs text-muted">guest</span>}
      </span>
      {onClaim && (
        <Button size="sm" variant="ball" onClick={onClaim}>
          That&apos;s me
        </Button>
      )}
      {session.isDupr &&
        (canEdit ? (
          <input
            className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-right text-sm tabular-nums"
            value={rating}
            inputMode="decimal"
            placeholder="DUPR"
            aria-label={`DUPR rating for ${participant.name}`}
            onChange={(e) => setRating(e.target.value)}
            onBlur={() => {
              const parsed = parseRating(rating);
              if (parsed !== null) updateParticipant(participant.id, { rating: parsed });
              else setRating(participant.rating?.toString() ?? "");
            }}
          />
        ) : (
          <span className="text-sm tabular-nums text-muted">{participant.rating ?? "–"}</span>
        ))}
      {canRemove && !locked && (
        <button
          type="button"
          onClick={() => removeParticipant(participant.id)}
          aria-label={`Remove ${participant.name}`}
          className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-danger"
        >
          <Icon name="close" className="size-4" />
        </button>
      )}
    </div>
  );
}

function AddGroupSheet({ open, onClose, sessionId, myId }: { open: boolean; onClose: () => void; sessionId: string; myId: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add a group">
      <AddGroupBody sessionId={sessionId} myId={myId} onDone={onClose} />
    </Sheet>
  );
}

function AddGroupBody({ sessionId, myId, onDone }: { sessionId: string; myId: string; onDone: () => void }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string>();
  useEffect(() => {
    fetchMyGroups()
      .then(setGroups)
      .catch((e: Error) => {
        setError(e.message);
        setGroups([]);
      });
  }, []);

  if (!groups) return <Loading />;
  return (
    <div className="grid gap-3">
      {error && <p className="text-sm text-danger">{error}</p>}
      {result && <p className="text-sm font-medium text-accent">{result}</p>}
      {groups.length === 0 && !error && (
        <p className="text-sm text-muted">
          You&apos;re not in any groups yet. Save these players as a group, or make one on the{" "}
          <Link href="/app/groups" className="font-medium text-accent underline-offset-4 hover:underline">
            Groups
          </Link>{" "}
          page.
        </p>
      )}
      {groups.map((group) => (
        <button
          key={group.id}
          type="button"
          onClick={async () => {
            const added = await addGroupToSession(sessionId, group.members, myId);
            if (added === 0) return setResult(`Everyone in ${group.name} is already here.`);
            onDone();
          }}
          className="flex min-h-14 items-center gap-3 rounded-xl border border-line px-4 py-2 text-left hover:border-accent/50"
        >
          <div className="flex -space-x-2">
            {group.members.slice(0, 4).map((m) => (
              <PlayerIcon key={m.id} seed={m.userId ?? m.name} className="size-7 text-sm ring-2 ring-surface" />
            ))}
          </div>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{group.name}</span>
            <span className="block text-xs text-muted">
              {group.members.length} {group.members.length === 1 ? "player" : "players"} · {ownerLabel(group, myId)}
            </span>
          </span>
          <Icon name="plus" className="size-5 text-accent" />
        </button>
      ))}
    </div>
  );
}

function SaveGroupSheet({ open, onClose, participants, myId }: { open: boolean; onClose: () => void; participants: Participant[]; myId: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Save players as a group">
      <SaveGroupBody participants={participants} myId={myId} />
    </Sheet>
  );
}

/** Pick who to save (everyone ticked to start), then save as a new group or overwrite one you own. */
function SaveGroupBody({ participants, myId }: { participants: Participant[]; myId: string }) {
  const me = useMe();
  const [picked, setPicked] = useState(() => new Set(participants.map((p) => p.id)));
  const [owned, setOwned] = useState<Group[]>([]);
  const [target, setTarget] = useState<string>("new");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<{ id: string; name: string }>();
  const [duplicate, setDuplicate] = useState<SameGroupError>();
  useEffect(() => {
    fetchMyGroups()
      .then((groups) => setOwned(groups.filter((g) => g.createdBy === myId)))
      .catch((e: Error) => setError(e.message));
  }, [myId]);

  if (saved)
    return (
      <div className="grid gap-3">
        <p className="text-sm">
          Saved {picked.size} {picked.size === 1 ? "player" : "players"} to <strong>{saved.name}</strong>.
        </p>
        <ButtonLink href={`/app/groups/${saved.id}`} variant="secondary">
          Open group
        </ButtonLink>
      </div>
    );

  const toggle = (id: string) => {
    setDuplicate(undefined);
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const replacing = owned.find((g) => g.id === target);

  async function save() {
    setError(undefined);
    const members = participants.filter((p) => picked.has(p.id)).map((p) => ({ userId: p.userId, name: p.name, rating: p.rating }));
    setSaving(true);
    try {
      if (replacing) {
        await setGroupMembers(replacing.id, members);
        setSaved({ id: replacing.id, name: replacing.name });
      } else {
        const group = await createGroup(me?.name ?? "", members);
        setSaved({ id: group.id, name: group.name });
      }
    } catch (e) {
      if (e instanceof SameGroupError) setDuplicate(e);
      else setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Players</p>
        <div className="grid gap-1">
          {participants.map((p) => (
            <label key={p.id} className="flex min-h-11 items-center gap-3 rounded-lg px-1">
              <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <PlayerIcon seed={p.userId ?? p.name} className="size-7 text-sm" />
              <span className="min-w-0 flex-1 truncate">
                {p.name}
                {!p.userId && <span className="ml-2 text-xs text-muted">guest</span>}
              </span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Save to</p>
        <div className="grid gap-2">
          {[{ id: "new", name: "A new group", detail: "It gets a random name; rename it any time." }, ...owned.map((g) => ({ id: g.id, name: g.name, detail: `Replaces its ${g.members.length} players` }))].map(
            (option) => (
              <label
                key={option.id}
                className={cx("flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2", target === option.id ? "border-accent bg-accent/5" : "border-line")}
              >
                <input type="radio" name="save-to" className="size-5 accent-[var(--accent)]" checked={target === option.id} onChange={() => {
                    setTarget(option.id);
                    setDuplicate(undefined);
                  }} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{option.name}</span>
                  <span className="block text-xs text-muted">{option.detail}</span>
                </span>
              </label>
            ),
          )}
        </div>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
      {duplicate ? (
        <SameGroupWarning error={duplicate} />
      ) : (
        <Button size="lg" disabled={saving || picked.size === 0} onClick={save}>
          {saving ? "Saving…" : replacing ? `Overwrite ${replacing.name}` : `Save ${picked.size} as a new group`}
        </Button>
      )}
    </div>
  );
}
