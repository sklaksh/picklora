import { Suspense } from "react";
import { GroupScreen } from "@/components/GroupScreen";
import { Loading } from "@/components/ui";

export default function GroupPage({ params }: PageProps<"/app/groups/[groupId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <GroupScreen params={params} />
    </Suspense>
  );
}
