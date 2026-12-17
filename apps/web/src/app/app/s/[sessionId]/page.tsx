import { Suspense } from "react";
import { SessionScreen } from "@/components/SessionScreen";
import { Loading } from "@/components/ui";

export default function SessionPage({ params }: PageProps<"/app/s/[sessionId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <SessionScreen params={params} />
    </Suspense>
  );
}
