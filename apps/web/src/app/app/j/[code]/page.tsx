import { Suspense } from "react";
import { JoinByLink } from "@/components/JoinByLink";
import { Loading } from "@/components/ui";

/** Short join link: picklora.com/app/j/K7PM. Signs in first if needed, then joins. */
export default function JoinPage({ params }: PageProps<"/app/j/[code]">) {
  return (
    <Suspense fallback={<Loading />}>
      <JoinByLink params={params} />
    </Suspense>
  );
}
