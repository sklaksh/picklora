"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect } from "react";
import { Badge, ButtonLink, Card, Icon, Loading, Logo } from "@/components/ui";
import { db, type Session } from "@/lib/data";
import { formatWhen } from "@/lib/format";
import { useMe } from "@/lib/me";
import { pullMySessions } from "@/lib/sync";

export default function HomePage() {
  const me = useMe();
  // Bring down sessions created, joined or opened on other devices.
  const myId = me?.id;
  useEffect(() => {
    if (myId) pullMySessions().catch((error) => console.warn("Sync failed", error));
  }, [myId]);
  // Split by date inside the query, which runs only in the browser, so the server render never reads the clock.
  const lists = useLiveQuery(async () => {
    const all = await db.sessions.orderBy("createdAt").reverse().toArray();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return {
      all,
      upcoming: all.filter((s) => new Date(s.startsAt) >= startOfToday),
      past: all.filter((s) => new Date(s.startsAt) < startOfToday),
    };
  }, []);
  const sessions = lists?.all;

  return (
    <>
      <header className="flex items-center justify-between py-5">
        <Logo />
        <span className="text-sm text-muted">{me?.name}</span>
      </header>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Sessions</h1>
          <p className="text-sm text-muted">Round robins and brackets, run from the courts.</p>
        </div>
        <ButtonLink href="/app/new">
          <Icon name="plus" className="size-4" /> New
        </ButtonLink>
      </div>

      {!sessions ? (
        <Loading />
      ) : sessions.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <p className="font-display text-lg font-semibold">No sessions yet</p>
          <p className="mt-1 text-sm text-muted">Create one, add players, then pick a format.</p>
          <ButtonLink href="/app/new" className="mt-5">
            Create a session
          </ButtonLink>
        </Card>
      ) : (
        <div className="grid gap-8">
          <SessionList title="Today & upcoming" sessions={lists.upcoming} />
          <SessionList title="Past" sessions={lists.past} />
        </div>
      )}
    </>
  );
}

function SessionList({ title, sessions }: { title: string; sessions: Session[] }) {
  if (!sessions.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="grid gap-2">
        {sessions.map((session) => (
          <Link key={session.id} href={`/app/s/${session.id}`} className="block">
            <Card className="flex items-center gap-4 p-4 transition hover:border-accent/50">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-display font-semibold">{session.name}</h3>
                  {session.isDupr && <Badge tone="accent">DUPR</Badge>}
                </div>
                <p className="mt-0.5 truncate text-sm text-muted">
                  {formatWhen(session.startsAt)}
                  {session.venue && ` · ${session.venue}`} · {session.courts} {session.courts === 1 ? "court" : "courts"}
                </p>
              </div>
              <Icon name="chevron" className="size-5 text-muted" />
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}
