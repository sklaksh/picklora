import { Suspense } from "react";
import { EventScreen } from "@/components/EventScreen";
import { Loading } from "@/components/ui";

export default function EventPage({ params }: PageProps<"/app/s/[sessionId]/e/[eventId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <EventScreen params={params} />
    </Suspense>
  );
}
