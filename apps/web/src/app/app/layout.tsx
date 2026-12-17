import { AppShell } from "@/components/AppShell";

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    // Wide enough for a two-column court board on tablets; side padding respects iPhone/iPad safe areas.
    <div className="mx-auto w-full max-w-3xl px-[max(1rem,env(safe-area-inset-left))] pb-[max(6rem,env(safe-area-inset-bottom))]">
      <AppShell>{children}</AppShell>
    </div>
  );
}
