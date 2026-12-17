import type { Me } from "@/lib/me";
import { cx } from "./ui";

export function Avatar({ me, size = "size-9" }: { me: Me; size?: string }) {
  if (me.avatarUrl) {
    // Google profile photos come from an external host; a plain img avoids configuring next/image domains.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" className={cx(size, "rounded-full object-cover")} />;
  }
  return (
    <span className={cx(size, "grid place-items-center rounded-full bg-surface-2 text-xs font-bold text-muted")}>
      {me.name.slice(0, 2).toUpperCase()}
    </span>
  );
}
