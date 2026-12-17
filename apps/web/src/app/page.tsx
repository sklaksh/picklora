import { LandingActions } from "@/components/LandingActions";
import { Logo } from "@/components/ui";

// Written for every player in the group, not just whoever organizes.
const reasons = [
  { name: "Know where you're playing", detail: "Your court, your partner and who's up next, live on your phone. No crowding around a clipboard." },
  { name: "Score it yourself", detail: "Tap in the score the moment your game ends. Everyone's standings update right away." },
  { name: "See where you stand", detail: "Live standings and brackets, from casual round robins to triple elimination." },
  { name: "Keep your history", detail: "Every session you've played, with your record and finishes, in one place." },
];

export default function Landing() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-6">
      <Logo />
      <section className="py-14 sm:py-20">
        <p className="text-sm font-semibold uppercase tracking-widest text-accent">For everyone on the court</p>
        <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
          Less waiting.
          <br />
          More pickleball.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Join your group&apos;s session with a code, see your next match, enter your scores and watch the standings move, all from your phone or tablet.
        </p>
        <LandingActions />
      </section>
      <section className="grid gap-3 sm:grid-cols-2">
        {reasons.map((reason) => (
          <div key={reason.name} className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-display font-semibold">{reason.name}</h2>
            <p className="mt-1 text-sm text-muted">{reason.detail}</p>
          </div>
        ))}
      </section>
      <p className="mt-6 text-sm text-muted">
        <strong className="text-ink">Running the session?</strong> Set it up in a minute. Picklora builds the schedule, fills the courts and keeps working when
        the signal doesn&apos;t.
      </p>
      <footer className="mt-auto pt-12 text-xs text-muted">picklora.com</footer>
    </main>
  );
}
