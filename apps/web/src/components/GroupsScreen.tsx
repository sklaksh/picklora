"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createGroup, fetchMyGroups, knownPlayers, ownerLabel, SameGroupError, type Group, type NewMember } from "@/lib/groups";
import { useMe } from "@/lib/me";
import { PlayerIcon } from "./PlayerIcon";
import { SameGroupWarning } from "./SameGroupWarning";
import { Button, Card, cx, Icon, inputClass, Loading, Sheet, TopBar } from "./ui";

export function GroupsScreen() {
  const me = useMe();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);

  const myId = me?.id;
  useEffect(() => {
    if (!myId) return;
    fetchMyGroups()
      .then(setGroups)
      .catch((e: Error) => {
        setError(e.message);
        setGroups([]);
      });
  }, [myId]);

  return (
    <>
      <TopBar
        back="/app"
        title="Groups"
        right={
          <Button size="sm" onClick={() => setCreating(true)} disabled={!me}>
            <Icon name="plus" className="size-4" /> New group
          </Button>
        }
      />
      <p className="mb-4 text-sm text-muted">Save the people you play with, then add everyone to a session in one tap.</p>
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      {!groups ? (
        <Loading />
      ) : groups.length === 0 ? (
        <Card className="p-5 text-sm text-muted">No groups yet. Make one here, or save a session&apos;s players as a group.</Card>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {groups.map((group) => (
            <Link key={group.id} href={`/app/groups/${group.id}`}>
              <Card className="flex items-center gap-4 p-4 transition hover:border-accent/50">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display font-semibold">{group.name}</h2>
                  <p className="text-sm text-muted">
                    {group.members.length} {group.members.length === 1 ? "player" : "players"} · {ownerLabel(group, me?.id)}
                  </p>
                </div>
                <Icon name="chevron" className="size-5 text-muted" />
              </Card>
            </Link>
          ))}
        </div>
      )}
      {me && (
        <Sheet open={creating} onClose={() => setCreating(false)} title="New group">
          <NewGroupBody me={me} />
        </Sheet>
      )}
    </>
  );
}

/** Pick the players first (the owner needn't be one of them); a group can't be empty. */
function NewGroupBody({ me }: { me: { id: string; name: string } }) {
  const router = useRouter();
  const [known, setKnown] = useState<NewMember[]>([]);
  const [picked, setPicked] = useState<NewMember[]>([]);
  const [guest, setGuest] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicate, setDuplicate] = useState<SameGroupError>();
  useEffect(() => {
    knownPlayers(me.id).then(setKnown);
  }, [me.id]);

  const key = (m: NewMember) => m.userId ?? `guest:${m.name.trim().toLowerCase()}`;
  const isPicked = (m: NewMember) => picked.some((p) => key(p) === key(m));
  const toggle = (m: NewMember) => {
    setDuplicate(undefined);
    setPicked((current) => (current.some((p) => key(p) === key(m)) ? current.filter((p) => key(p) !== key(m)) : [...current, m]));
  };
  const guests = picked.filter((m) => !m.userId);
  const choices = [{ userId: me.id, name: me.name }, ...known];

  async function create() {
    setError(undefined);
    setSaving(true);
    try {
      const group = await createGroup(me.name, picked);
      router.push(`/app/groups/${group.id}`);
    } catch (e) {
      if (e instanceof SameGroupError) setDuplicate(e);
      else setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">People you&apos;ve played with</p>
        <div className="flex flex-wrap gap-2">
          {choices.map((m) => (
            <button
              key={m.userId}
              type="button"
              aria-pressed={isPicked(m)}
              onClick={() => toggle(m)}
              className={cx(
                "inline-flex min-h-11 items-center gap-2 rounded-full border py-1 pr-4 pl-1.5 text-sm font-medium",
                isPicked(m) ? "border-accent bg-accent/10" : "border-line bg-surface hover:border-accent/50",
              )}
            >
              <PlayerIcon seed={m.userId!} className="size-7 text-sm" />
              {m.userId === me.id ? "Me" : m.name}
              {isPicked(m) && <Icon name="close" className="size-3.5 text-muted" />}
            </button>
          ))}
          {guests.map((m) => (
            <button
              key={key(m)}
              type="button"
              aria-pressed
              onClick={() => toggle(m)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-accent bg-accent/10 py-1 pr-4 pl-1.5 text-sm font-medium"
            >
              <PlayerIcon seed={m.name} className="size-7 text-sm" />
              {m.name} <span className="text-xs text-muted">guest</span>
              <Icon name="close" className="size-3.5 text-muted" />
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const name = guest.trim();
          if (!name) return;
          if (!isPicked({ name })) toggle({ name });
          setGuest("");
        }}
      >
        <input className={inputClass} value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Add a guest by name" maxLength={40} aria-label="Guest name" />
        <Button type="submit" variant="secondary" disabled={!guest.trim()} aria-label="Add guest">
          <Icon name="plus" />
        </Button>
      </form>

      {error && <p className="text-sm text-danger">{error}</p>}
      {duplicate ? (
        <SameGroupWarning error={duplicate} />
      ) : (
        <Button size="lg" disabled={saving || picked.length === 0} onClick={create}>
          {saving ? "Creating…" : picked.length === 0 ? "Pick at least one player" : `Create group of ${picked.length}`}
        </Button>
      )}
    </div>
  );
}
