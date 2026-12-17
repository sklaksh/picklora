"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { useMe } from "@/lib/me";
import { joinWithCode } from "@/lib/sync";
import { JoinCodeForm } from "./JoinCode";
import { Card, Loading, TopBar } from "./ui";

export function JoinByLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const me = useMe();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const myId = me?.id;

  useEffect(() => {
    if (!myId) return;
    let cancelled = false;
    joinWithCode(code).then((result) => {
      if (cancelled) return;
      if (result.ok) router.replace(`/app/s/${result.sessionId}`);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [code, myId, router]);

  if (!error) return <Loading />;
  return (
    <>
      <TopBar back="/app" title="Join a session" />
      <Card className="grid gap-4 p-5">
        <p className="text-sm text-danger">{error}</p>
        <JoinCodeForm onJoined={(id) => router.replace(`/app/s/${id}`)} autoFocus />
      </Card>
    </>
  );
}
