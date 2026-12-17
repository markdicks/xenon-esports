import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/Button";
import { CollaborationHero } from "@/components/collaborations/CollaborationHero";
import { EventCollaborators } from "@/components/collaborations/EventCollaborators";
import { collaborators, eventOrganisers } from "@/data/collaborations";
import { publicCommunityEvent } from "@/lib/community-events";
import { tournamentCheckInWindow, valorantEventId } from "@/lib/community-contract";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { valorantScheduleTime, valorantTeamSignupPath, valorantTournamentSchedule } from "@/lib/valorant-team-contract";
import { publicTeamSignupStatus } from "@/lib/valorant-teams";
import { publicValorantEventBracket, valorantEventBracketDestination } from "@/lib/valorant-event-bracket";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Xenon x PPP | December Valorant Event",
  description: "Follow the Xenon x PPP Valorant 5v5 bracket and see the tournament results.",
  alternates: { canonical: "/events/valorant" },
  openGraph: { title: "Xenon x PPP - Valorant", description: "Two communities. One shared Valorant event. Where community comes first.", images: [collaborators[0].artwork] },
};
export default async function ValorantEventPage() {
  const [event, signup, bracket] = await Promise.all([publicCommunityEvent(valorantEventId, false), publicTeamSignupStatus(), publicValorantEventBracket()]);
  const destination = valorantEventBracketDestination(event, signup, bracket);
  if (destination) redirect(destination);
  const result = bracket?.result;
  const complete = Boolean(result) || event.settings.status === "complete";
  const checkIn = tournamentCheckInWindow(event.settings);
  const signupOpen = !complete && (signup.open || signup.lateRequestOpen);
  return <main className="xenon-shell collab-event min-h-screen"><Navbar />
    <CollaborationHero eyebrow="December 2026 / Valorant / Event collaboration" title="Xenon x PPP" artwork={collaborators[0].artwork} artworkAlt={collaborators[0].artworkAlt} logo={collaborators[0].logo}>
      <p className="collaboration-slogan">Two communities. One shared event.</p>
      <p className="collaboration-hero-description">The December 5v5 Valorant tournament from Xenon Esports and Powerpuff Potatoes.</p>
      {signupOpen || bracket ? <div className="collaboration-actions">
        {signupOpen ? <Button href={valorantTeamSignupPath}>{signup.lateRequestOpen ? "Request a late 5v5 spot" : "Sign up for the 5v5"}</Button> : null}
        {bracket ? <Button href={bracket.href} variant={signupOpen ? "secondary" : "primary"}>View {complete ? "full" : "tournament"} bracket</Button> : null}
      </div> : null}
    </CollaborationHero>
    <section className="px-5 py-10 sm:px-8 sm:py-14"><div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-4"><Link href="/events" className="collaboration-text-link">All December events<span aria-hidden="true"> &rarr;</span></Link><span className="collaboration-status">{complete ? "Complete" : event.settings.status === "closed" ? "Closed" : event.settings.status === "announced" ? "Announced" : "In planning"}</span></div>
      {complete ? <section aria-labelledby="tournament-results" className="mt-8 rounded-xl border border-white/15 bg-white/[0.06] p-5 sm:p-8">
        <h2 id="tournament-results" className="font-display text-3xl font-black text-white">Tournament results</h2>
        {result ? <>
          <p className="mt-4 font-display text-2xl font-black text-ion sm:text-4xl">{result.champion}</p>
          <p className="mt-1 text-sm font-bold uppercase tracking-wider text-steel">5v5 champion</p>
          <dl className="mt-6 grid gap-5 border-t border-white/15 pt-5 text-sm sm:grid-cols-3">
            {result.runnerUp ? <div><dt className="font-bold text-white">Runner-up</dt><dd className="mt-1 text-steel">{result.runnerUp}</dd></div> : null}
            {result.finalScore || result.walkover ? <div><dt className="font-bold text-white">{result.finalLabel}</dt><dd className="mt-1 text-steel">{result.finalScore ? `${result.champion} won ${result.finalScore}` : "Decided by walkover"}</dd></div> : null}
            <div><dt className="font-bold text-white">Series played</dt><dd className="mt-1 text-steel">{result.seriesPlayed}</dd></div>
          </dl>
        </> : <p className="mt-4 text-steel">Final results are awaiting publication.</p>}
      </section> : null}
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.2fr_0.8fr]"><div className="community-event-details"><p className="collaboration-eyebrow">The main event</p><h2 className="mt-4 font-display text-3xl font-black text-white">Valorant 5v5 Tournament</h2>{signupOpen ? <p className="mt-5 max-w-3xl leading-8 text-steel">{signup.lateRequestOpen ? "Send a solo or team request by 5:00 p.m. SAST on 11 December. Organisers review each request before confirming a spot." : "Bracket teams have five starters and can list one substitute. Solo players and team captains need to be in Xenon Discord."}</p> : null}<p className="mt-4 max-w-3xl leading-8 text-steel">{collaborators[0].events[0].contribution}</p></div>
        <dl className="collaboration-event-facts">
          <div><dt>Tournament starts</dt><dd>{valorantTournamentSchedule(event.settings)}</dd></div>
          {!complete && checkIn.opensAt && checkIn.closesAt ? <div><dt>Captain check-in</dt><dd>Opens {valorantScheduleTime(checkIn.opensAt)}. {checkIn.onTimeClosesAt ? <>On-time check-in ends {valorantScheduleTime(checkIn.onTimeClosesAt)}. Late check-in ends {valorantScheduleTime(checkIn.closesAt)}.</> : <>Closes {valorantScheduleTime(checkIn.closesAt)}.</>}</dd></div> : null}
          <div><dt>Format</dt><dd>{event.settings.format || "Standard 5v5"}</dd></div>
          <div><dt>Organisers</dt><dd>{eventOrganisers(event.id, event.settings.organisers).join(", ")}</dd></div>
        </dl>
      </div>
      {!event.available ? <p className="community-notice mt-6" role="status">Live event details are temporarily unavailable.</p> : null}
      {event.settings.links.length ? <nav aria-label="Related event links" className="mt-6 flex flex-wrap gap-5">{event.settings.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="collaboration-text-link">{link.label}<span aria-hidden="true"> &#8599;</span></a>)}</nav> : null}
      <EventCollaborators eventId={event.id} />
      <div className="mt-8 flex flex-wrap items-center gap-6"><Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">Join Xenon Discord</Button><Link href="/collaborations" className="collaboration-text-link">Explore our collaborations<span aria-hidden="true"> &rarr;</span></Link><Link href="/obs" className="collaboration-text-link">OBS Stream Links<span aria-hidden="true"> &rarr;</span></Link></div>
    </div></section><Footer /></main>;
}
