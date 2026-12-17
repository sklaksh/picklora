"use client";

import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useState } from "react";
import { randomGroupName } from "@/lib/groupNames";
import {
  createGroup,
  deleteGroup,
  fetchGroup,
  knownPlayers,
  leaveGroup,
  ownerLabel,
  renameGroup,
  SameGroupError,
  setGroupMembers,
  type Group,
  type NewMember,
} from "@/lib/groups";
import { useMe } from "@/lib/me";
import { PlayerIcon } from "./PlayerIcon";
import { SameGroupWarning } from "./SameGroupWarning";
import { Badge, Button, Card, Icon, inputClass, Loading, NotFound, TopBar } from "./ui";

export function GroupScreen({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = use(params);
  const me = useMe();
  const [group, setGroup] = useState<Group | null | undefined>(undefined);
  const [error, setError] = useState<string>();

  const reload = useCallback(
    () =>
      fetchGroup(groupId)
        .then(setGroup)
        .catch((e: Error) => {
          setError(e.message);
          setGroup((g) => g ?? null);
        }),
    [groupId],
  );
  const myId = me?.id;
  useEffect(() => {
    if (myId) void reload();
  }, [myId, reload]);

  if (group === null) return error ? <ErrorView message={error} /> : <NotFound what="Group" back="/app/groups" />;
  if (!group || !me) return <Loading />;
  return <GroupView group={group} myId={me.id} myName={me.name} reload={reload} />;
}

function ErrorView({ message }: { message: string }) {
  return (
    <>
      <TopBar back="/app/groups" title="Group" />
      <Card className="p-5 text-sm text-danger">{message}</Card>
    </>
  );
}

function GroupView({ group, myId, myName, reload }: { group: Group; myId: string; myName: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const isOwner = group.createdBy === myId;
  const myRow = group.members.find((m) => m.userId === myId);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [duplicate, setDuplicate] = useState<SameGroupError>();

  const asNew = (members: Group["members"]): NewMember[] => members.map(({ userId, name, rating }) => ({ userId, name, rating }));

  /** The server refuses changes that would leave the owner with two groups of exactly the same people. */
  const run = async (action: () => Promise<unknown>) => {
    setError(undefined);
    setDuplicate(undefined);
    try {
      await action();
      await reload();
    } catch (e) {
      if (e instanceof SameGroupError) setDuplicate(e);
      else setError((e as Error).message);
    }
  };
  const setPlayers = (members: NewMember[]) => run(() => setGroupMembers(group.id, members));

  return (
    <>
      <TopBar back="/app/groups" title={group.name} subtitle={`${group.members.length} ${group.members.length === 1 ? "player" : "players"} · ${ownerLabel(group, myId)}`} />
      {isOwner && <Rename group={group} onRenamed={reload} />}
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      {duplicate && (
        <div className="mb-4">
          <SameGroupWarning error={duplicate} />
        </div>
      )}

      <section className="mb-8">
        <h2 className="mb-3 font-display text-xl font-semibold">Players</h2>
        <Card className="divide-y divide-line">
          {group.members.length === 0 && <p className="p-4 text-sm text-muted">No players yet.</p>}
          {group.members.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <PlayerIcon seed={m.userId ?? m.name} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {m.name}
                {!m.userId && <span className="ml-2 text-xs text-muted">guest</span>}
              </span>
              {m.userId === myId && <Badge>You</Badge>}
              {m.userId === group.createdBy && <Badge tone="accent">Owner</Badge>}
              {/* A group always keeps at least one player; delete the group instead. */}
              {isOwner && group.members.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPlayers(asNew(group.members.filter((x) => x.id !== m.id)))}
                  aria-label={`Remove ${m.name}`}
                  className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-danger"
                >
                  <Icon name="close" className="size-4" />
                </button>
              )}
            </div>
          ))}
        </Card>
        {isOwner && <AddMembers group={group} myId={myId} myName={myName} onAdd={(members) => setPlayers([...asNew(group.members), ...members])} />}
      </section>

      {!isOwner && (
        <Button
          variant="secondary"
          className="mb-3 w-full"
          onClick={() =>
            run(async () => {
              const copy = await createGroup(myName, asNew(group.members));
              router.push(`/app/groups/${copy.id}`);
            })
          }
        >
          Save a copy as my group
        </Button>
      )}

      {isOwner ? (
        confirmDelete ? (
          <Card className="grid gap-3 p-4">
            <p className="text-sm">Delete {group.name}? Sessions keep their players; only the group goes.</p>
            <div className="flex gap-2">
              <Button variant="danger" onClick={() => run(() => deleteGroup(group.id)).then(() => router.replace("/app/groups"))}>
                Delete group
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
            </div>
          </Card>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            Delete group
          </Button>
        )
      ) : (
        myRow && (
          <Button variant="danger" onClick={() => leaveGroup(myRow.id).then(() => router.replace("/app/groups"), (e: Error) => setError(e.message))}>
            Leave group
          </Button>
        )
      )}
    </>
  );
}

function Rename({ group, onRenamed }: { group: Group; onRenamed: () => Promise<void> }) {
  const [name, setName] = useState(group.name);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const changed = name.trim().replace(/\s+/g, " ") !== group.name;
  return (
    <form
      className="mb-6 grid gap-1.5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!changed || saving) return;
        setSaving(true);
        const failed = await renameGroup(group.id, name);
        setError(failed);
        if (!failed) await onRenamed();
        setSaving(false);
      }}
    >
      <span className="text-xs font-semibold uppercase tracking-wide text-muted">Group name</span>
      <div className="flex gap-2">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Group name" />
        <Button type="button" variant="secondary" onClick={() => setName(randomGroupName())} aria-label="Suggest another name" title="Suggest another name">
          <Icon name="shuffle" />
        </Button>
        <Button type="submit" disabled={!changed || saving}>
          Save
        </Button>
      </div>
      {error && <span className="text-xs text-danger">{error}</span>}
    </form>
  );
}

function AddMembers({ group, myId, myName, onAdd }: { group: Group; myId: string; myName: string; onAdd: (members: NewMember[]) => Promise<void> }) {
  const [guest, setGuest] = useState("");
  const [known, setKnown] = useState<NewMember[]>([]);
  useEffect(() => {
    knownPlayers().then(setKnown);
  }, []);
  const inGroup = new Set(group.members.flatMap((m) => (m.userId ? [m.userId] : [])));
  const suggestions = known.filter((p) => !inGroup.has(p.userId!) && p.userId !== myId);
  const meMissing = !inGroup.has(myId);

  return (
    <div className="mt-3 grid gap-3">
      <form
        className="flex gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!guest.trim()) return;
          await onAdd([{ name: guest.trim() }]);
          setGuest("");
        }}
      >
        <input className={inputClass} value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Add a guest by name" maxLength={40} aria-label="Guest name" />
        <Button type="submit" disabled={!guest.trim()} aria-label="Add guest">
          <Icon name="plus" />
        </Button>
      </form>
      {(suggestions.length > 0 || meMissing) && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">People you&apos;ve played with</p>
          <div className="flex flex-wrap gap-2">
            {meMissing && <Chip label="Me" onClick={() => onAdd([{ userId: myId, name: myName }])} />}
            {suggestions.map((p) => (
              <Chip key={p.userId} label={p.name} onClick={() => onAdd([p])} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-medium hover:border-accent/50">
      <Icon name="plus" className="size-4 text-accent" />
      {label}
    </button>
  );
}
