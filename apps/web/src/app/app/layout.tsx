import { AppShell } from "@/components/AppShell";

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24">
      <AppShell>{children}</AppShell>
    </div>
  );
}
