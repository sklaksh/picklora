"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Button, Card, Loading, TopBar } from "@/components/ui";
import { db } from "@/lib/data";
import { signOut, useMe } from "@/lib/me";

export default function AccountPage() {
  const me = useMe();
  const pending = useLiveQuery(() => db.outbox.count(), []) ?? 0;
  const [confirming, setConfirming] = useState(false);
  if (!me) return <Loading />;

  return (
    <>
      <TopBar back="/app" title="Account" />
      <Card className="flex items-center gap-4 p-5">
        <Avatar me={me} size="size-14" />
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-semibold">{me.name}</p>
          {me.email && <p className="truncate text-sm text-muted">{me.email}</p>}
          <p className="mt-1 text-xs text-muted">Signed in with Google</p>
        </div>
      </Card>
      <p className="mt-3 text-xs text-muted">Your name and photo come from your Google account. Change them there and they update here next time you sign in.</p>

      <div className="mt-8 grid gap-2">
        {pending > 0 && confirming && (
          <p className="text-sm text-warn">
            {pending} {pending === 1 ? "change hasn't" : "changes haven't"} synced yet. Signing out now loses {pending === 1 ? "it" : "them"}. Connect to the internet first if you can.
          </p>
        )}
        <Button
          variant="danger"
          onClick={() => (pending > 0 && !confirming ? setConfirming(true) : signOut())}
        >
          {pending > 0 && confirming ? "Sign out anyway" : "Sign out"}
        </Button>
        <p className="text-xs text-muted">Signing out removes this device&apos;s copy of your sessions. Everything synced stays in your account.</p>
      </div>
    </>
  );
}
