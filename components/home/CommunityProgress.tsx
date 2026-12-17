import Link from "next/link";
import { AwarenessBadge } from "@/components/collaborations/AwarenessBadge";
import { ValorantEventActions } from "@/components/events/ValorantEventActions";
import { collaborators } from "@/data/collaborations";
import { opportunityHref } from "@/data/recruitment-opportunities";
import type { PublicEvent } from "@/lib/community-contract";
import { visibleOpportunities } from "@/lib/recruitment-opportunities";
import { publicValorantEventBracket } from "@/lib/valorant-event-bracket";

export async function CommunityProgress({ valorantEvent }: { valorantEvent: Promise<PublicEvent> }) {
  const [valorant, bracket] = await Promise.all([valorantEvent, publicValorantEventBracket()]);
  const rosters = visibleOpportunities().filter(({ id }) => id === "rocket-league-roster" || id === "valorant-roster");

  return (
    <section className="border-y border-white/10 px-5 py-14 sm:px-8 sm:py-16" aria-labelledby="road-underway">
      <div className="mx-auto max-w-7xl">
        <h2 id="road-underway" className="max-w-4xl font-display text-3xl font-black leading-tight text-white sm:text-5xl">What we’re working on</h2>
        <p className="mt-4 max-w-3xl leading-7 text-steel">
          We’ve signed our first two Rocket League teams, and we’re still meeting new players and creators across Xenon.
        </p>
        <ul className="mt-4 flex flex-wrap gap-x-7 gap-y-1 text-sm font-bold text-ion">
          {rosters.map((opportunity) => <li key={opportunity.id}>
            <Link href={opportunityHref(opportunity)} className="inline-flex min-h-11 items-center hover:underline">{opportunity.title}</Link>
          </li>)}
          <li><Link href="/collaborations#partner-with-xenon" className="inline-flex min-h-11 items-center gap-2 text-steel hover:text-ion hover:underline">Partner with Xenon <span aria-hidden="true">→</span></Link></li>
        </ul>
        <div className="mt-7 rounded-lg border border-white/12 bg-white/[0.04] p-5 sm:p-6">
          <div className="grid gap-5 lg:grid-cols-2 lg:items-end">
            <div>
              <h3 className="font-display text-xl font-black text-white">Xenon x PPP Valorant 5v5</h3>
              <p className="mt-2 text-sm leading-6 text-steel">{bracket?.result ? `${bracket.result.champion} won the 5v5 tournament.` : "Follow the 5v5 tournament for match times and results."}</p>
            </div>
            <ValorantEventActions event={valorant} bracket={bracket} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-4">
            <AwarenessBadge partner={collaborators[0]} />
            <Link href="/events#rocket-league" className="inline-flex min-h-11 items-center text-sm font-bold text-ion hover:underline">Rocket League community event</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
