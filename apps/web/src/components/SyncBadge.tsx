"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/data";
import { useOnline } from "@/lib/online";
import type { SyncStatus } from "@/lib/sync";
import { Badge } from "./ui";

export function SyncBadge({ status }: { status: SyncStatus }) {
  const online = useOnline();
  const pending = useLiveQuery(() => db.outbox.count(), []) ?? 0;

  if (!online || status === "offline")
    return <Badge tone="warn">Offline{pending ? ` · ${pending} to sync` : " · saved on this device"}</Badge>;
  if (status === "error") return <Badge tone="danger">Sync problem · saved on this device</Badge>;
  if (pending || status === "syncing" || status === "waiting") return <Badge>Syncing…</Badge>;
  return <Badge tone="accent">Synced</Badge>;
}
