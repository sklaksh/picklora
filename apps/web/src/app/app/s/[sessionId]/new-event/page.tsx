import { Suspense } from "react";
import { EventSetup } from "@/components/EventSetup";
import { Loading } from "@/components/ui";

export default function NewEventPage({ params }: PageProps<"/app/s/[sessionId]/new-event">) {
  return (
    <Suspense fallback={<Loading />}>
      <EventSetup params={params} />
    </Suspense>
  );
}
