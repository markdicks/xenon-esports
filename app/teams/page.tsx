import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageIntro } from "@/components/layout/PageIntro";
import { rocketLeagueRosters } from "@/data/competitive";

export const metadata: Metadata = {
  title: "Teams | Xenon Esports",
  description: "Meet Xenon’s Rocket League rosters and team staff, and follow the development of our VALORANT division.",
  alternates: { canonical: "/teams" },
  robots: { index: false, follow: false },
};

export default function TeamsPage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <PageIntro backdrop="TEAMS" title="Xenon teams" description="Two Rocket League rosters are signed, and our VALORANT division is taking shape." />

      <div className="mx-auto max-w-7xl space-y-14 px-5 py-12 sm:px-8 sm:py-16">
        <section id="rocket-league" className="scroll-mt-28" aria-labelledby="rocket-league-title">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
            <h2 id="rocket-league-title" className="font-display text-3xl font-black text-white sm:text-4xl">Rocket League</h2>
            <Link href={{ pathname: "/updates", query: { category: "Rocket League" } }} className="text-sm font-semibold text-ion hover:underline">Rocket League news <span aria-hidden="true">→</span></Link>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {rocketLeagueRosters.map((roster) => (
              <article key={roster.id} id={roster.id} className="scroll-mt-28 rounded-lg border border-white/10 border-t-2 border-t-volt/80 bg-carbon/70 p-6 sm:p-8">
                <h3 className="font-display text-2xl font-black text-white">{roster.name}</h3>
                <p className="mt-2 text-sm leading-6 text-steel">{roster.description}</p>
                <div className="mt-6 border-t border-white/10 pt-5">
                  <h4 className="text-sm font-semibold text-white">Players</h4>
                  {roster.players.length ? (
                    <ul className="mt-2 grid gap-2 text-steel sm:grid-cols-2">
                      {roster.players.map((player) => <li key={player}>{player}</li>)}
                    </ul>
                  ) : <p className="mt-2 text-sm text-steel">Player names will be announced soon.</p>}
                </div>
                {roster.staff.length ? (
                  <div className="mt-5 border-t border-white/10 pt-5">
                    <h4 className="text-sm font-semibold text-white">Team staff</h4>
                    <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                      {roster.staff.map(({ role, name }) => (
                        <div key={role}>
                          <dt className="text-sm text-steel">{role}</dt>
                          <dd className="mt-0.5 text-sm font-semibold text-white">{name ?? "Signed · Name to follow"}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>

        <section id="valorant" className="scroll-mt-28 border-t border-white/15 pt-8" aria-labelledby="valorant-title">
          <h2 id="valorant-title" className="font-display text-3xl font-black text-white sm:text-4xl">VALORANT</h2>
          <p className="mt-3 max-w-2xl leading-7 text-steel">Our competitive roster is in development. If you’d like to play for Xenon, tell us about your game and the roles you play.</p>
          <Link href="/join/interest?areas=Competitive&opportunity=valorant-roster" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-ion hover:underline">Express VALORANT interest <span aria-hidden="true">→</span></Link>
        </section>
      </div>
      <Footer />
    </main>
  );
}
