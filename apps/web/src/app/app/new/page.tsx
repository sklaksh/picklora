import { Suspense } from "react";
import { NewSessionForm } from "@/components/NewSessionForm";
import { Loading } from "@/components/ui";

/** Suspense because the form defaults its start time to the current clock. */
export default function NewSessionPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewSessionForm />
    </Suspense>
  );
}
