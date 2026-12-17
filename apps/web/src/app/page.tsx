import { ButtonLink, Logo } from "@/components/ui";

const formats = [
  { name: "Round robin", detail: "Singles, fixed or rotating partners. Reschedules when players come and go." },
  { name: "Single, double & triple elimination", detail: "Seeded brackets, byes, and game lengths that shrink as losses add up." },
  { name: "Live courts", detail: "Matches go to the next free court. Anyone in the session can enter scores." },
  { name: "Works offline", detail: "Keep scoring with no signal. Every save is kept, and conflicts are shown." },
];

export default function Landing() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-6">
      <Logo />
      <section className="py-14 sm:py-20">
        <p className="text-sm font-semibold uppercase tracking-widest text-accent">For pickleball organizers</p>
        <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
          Run the session.
          <br />
          Not the spreadsheet.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Picklora builds the schedule, sends matches to courts, checks scores and keeps standings live, right from your phone at the courts.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/app" size="lg">
            Start a session
          </ButtonLink>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2">
        {formats.map((format) => (
          <div key={format.name} className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-display font-semibold">{format.name}</h2>
            <p className="mt-1 text-sm text-muted">{format.detail}</p>
          </div>
        ))}
      </section>
      <footer className="mt-auto pt-12 text-xs text-muted">picklora.com</footer>
    </main>
  );
}
