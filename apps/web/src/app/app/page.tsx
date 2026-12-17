"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { JoinCodeForm } from "@/components/JoinCode";
import { Badge, Button, ButtonLink, Card, cx, Icon, Loading, Logo } from "@/components/ui";
import { formatWhen } from "@/lib/format";
import { loadMySessions, type Role, type SessionSummary } from "@/lib/history";
import { useMe } from "@/lib/me";
import { fetchPublicSessions, pullMySessions, type PublicSession } from "@/lib/sync";

const PAST_PREVIEW = 8;
const ROLE_LABEL: Record<Role, string> = { organizer: "Organizer", player: "Playing", following: "Following" };

export default function HomePage() {
  const me = useMe();
  const router = useRouter();
  const [publicSessions, setPublicSessions] = useState<PublicSession[] | null>(null);
  const [showAllPast, setShowAllPast] = useState(false);

  // Bring down sessions created, joined or unlocked on other devices, plus the public list.
  const myId = me?.id;
  useEffect(() => {
    if (!myId) return;
    pullMySessions().catch((error) => console.warn("Sync failed", error));
    fetchPublicSessions()
      .then(setPublicSessions)
      .catch(() => setPublicSessions([]));
  }, [myId]);

  // Split by date inside the query, which runs only in the browser, so the server render never reads the clock.
  const lists = useLiveQuery(async () => {
    if (!myId) return undefined;
    const all = await loadMySessions(myId);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(startOfToday);
    endOfToday.setDate(endOfToday.getDate() + 1);
    const when = (s: SessionSummary) => new Date(s.session.startsAt);
    return {
      ids: new Set(all.map((s) => s.session.id)),
      upcoming: all.filter((s) => when(s) >= startOfToday).sort((x, y) => +when(x) - +when(y)),
      past: all.filter((s) => when(s) < startOfToday).sort((x, y) => +when(y) - +when(x)),
      isToday: (s: SessionSummary) => when(s) < endOfToday,
    };
  }, [myId]);

  const otherPublic = publicSessions?.filter((s) => !lists?.ids.has(s.id)) ?? [];
  const past = lists ? (showAllPast ? lists.past : lists.past.slice(0, PAST_PREVIEW)) : [];

  return (
    <>
      <header className="flex items-center justify-between py-5">
        <Logo />
        {me && (
          <div className="flex items-center gap-2">
            <ButtonLink href="/app/groups" variant="ghost" size="sm">
              <Icon name="users" className="size-4" /> Groups
            </ButtonLink>
            <Link href="/app/account" aria-label="Your account" className="rounded-full ring-accent/40 hover:ring-2">
              <Avatar me={me} />
            </Link>
          </div>
        )}
      </header>

      <Card className="mb-8 p-4">
        <JoinCodeForm onJoined={(id) => router.push(`/app/s/${id}`)} />
      </Card>

      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Sessions</h1>
          <p className="text-sm text-muted">Round robins and brackets, run from the courts.</p>
        </div>
        <ButtonLink href="/app/new">
          <Icon name="plus" className="size-4" /> New
        </ButtonLink>
      </div>

      {!lists ? (
        <Loading />
      ) : (
        <div className="grid gap-8">
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Upcoming</h2>
            {lists.upcoming.length === 0 ? (
              <Card className="px-5 py-8 text-center text-sm text-muted">
                Nothing scheduled. Create a session, join a public one below, or enter a code above.
              </Card>
            ) : (
              <div className="grid gap-2">
                {lists.upcoming.map((summary) => (
                  <SessionCard key={summary.session.id} summary={summary} today={lists.isToday(summary)} />
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Open to everyone</h2>
            {publicSessions === null ? (
              <p className="text-sm text-muted">Looking for public sessions…</p>
            ) : otherPublic.length === 0 ? (
              <p className="text-sm text-muted">No other upcoming public sessions.</p>
            ) : (
              <div className="grid gap-2">
                {otherPublic.map((s) => (
                  <Link key={s.id} href={`/app/s/${s.id}`} className="block">
                    <Card className="flex items-center gap-4 p-4 transition hover:border-accent/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate font-display font-semibold">{s.name}</h3>
                          {s.isDupr && <Badge tone="accent">DUPR</Badge>}
                        </div>
                        <p className="mt-0.5 truncate text-sm text-muted">
                          {formatWhen(s.startsAt)}
                          {s.venue && ` · ${s.venue}`}
                        </p>
                      </div>
                      <Icon name="chevron" className="size-5 text-muted" />
                    </Card>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {lists.past.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Past · {lists.past.length}</h2>
              <div className="grid gap-2">
                {past.map((summary) => (
                  <SessionCard key={summary.session.id} summary={summary} past />
                ))}
              </div>
              {lists.past.length > PAST_PREVIEW && (
                <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowAllPast((v) => !v)}>
                  {showAllPast ? "Show fewer" : `Show all ${lists.past.length}`}
                </Button>
              )}
            </section>
          )}
        </div>
      )}
    </>
  );
}

function SessionCard({ summary, today, past }: { summary: SessionSummary; today?: boolean; past?: boolean }) {
  const { session, role, events } = summary;
  return (
    <Link href={`/app/s/${session.id}`} className="block">
      <Card className="p-4 transition hover:border-accent/50">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="mr-1 truncate font-display font-semibold">{session.name}</h3>
              {today && <Badge tone="ball">Today</Badge>}
              <Badge tone={role === "following" ? "neutral" : "accent"}>{ROLE_LABEL[role]}</Badge>
              {session.visibility === "public" && <Badge>Public</Badge>}
            </div>
            <p className="mt-0.5 truncate text-sm text-muted">
              {formatWhen(session.startsAt)}
              {session.venue && ` · ${session.venue}`}
            </p>
          </div>
          <Icon name="chevron" className="mt-1 size-5 shrink-0 text-muted" />
        </div>

        {events.length > 0 && (
          <ul className="mt-3 grid gap-1.5 border-t border-line pt-3 text-sm">
            {events.map((event) => (
              <li key={event.eventId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {event.name}
                  {event.name !== event.format && <span className="text-muted"> · {event.format}</span>}
                </span>
                <span className={cx("shrink-0 text-right tabular-nums", event.champion ? "font-semibold text-accent" : "text-muted")}>
                  {event.champion && <Icon name="trophy" className="mr-1 inline size-4 align-[-3px]" />}
                  {event.result ?? (event.finished ? (event.winner ? `Won by ${event.winner}` : "Finished") : past ? "Not finished" : event.progress)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Link>
  );
}
