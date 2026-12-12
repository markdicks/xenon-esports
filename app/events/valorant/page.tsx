import type { Metadata } from "next";
import Link from "next/link";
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
import { publicValorantBracketId } from "@/lib/brackets";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Xenon x PPP | December Valorant Event",
  description: "Sign up solo or enter a full or partial roster for the Xenon x PPP Valorant tournament.",
  alternates: { canonical: "/events/valorant" },
  openGraph: { title: "Xenon x PPP - Valorant", description: "Two communities. One shared Valorant event. Where community comes first.", images: [collaborators[0].artwork] },
};
export default async function ValorantEventPage() {
  const [event, signup, bracket] = await Promise.all([publicCommunityEvent(valorantEventId, false), publicTeamSignupStatus(), publicValorantBracketId()]);
  const checkIn = tournamentCheckInWindow(event.settings);
  const active = event.available && !["closed", "complete"].includes(event.settings.status);
  const signupLabel = signup.lateRequestOpen ? "Request a late 5v5 spot" : signup.open ? "Sign up for the 5v5" : "5v5 signup details";
  return <main className="xenon-shell collab-event min-h-screen"><Navbar />
    <CollaborationHero eyebrow="December 2026 / Valorant / Event collaboration" title="Xenon x PPP" artwork={collaborators[0].artwork} artworkAlt={collaborators[0].artworkAlt} logo={collaborators[0].logo}>
      <p className="collaboration-slogan">Two communities. One shared event.</p>
      <p className="collaboration-hero-description">Xenon and Powerpuff Potatoes are hosting a 5v5 Valorant tournament for solo players and teams.</p>
      <div className="collaboration-actions"><Button href={valorantTeamSignupPath}>{signupLabel}</Button><Link href="/events/valorant/pre-show" className="collaboration-text-link">1v1 pre-show details</Link></div>
    </CollaborationHero>
    <section className="px-5 py-10 sm:px-8 sm:py-14"><div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-4"><Link href="/events" className="collaboration-text-link">All December events<span aria-hidden="true"> &rarr;</span></Link><span className="collaboration-status">{event.settings.status === "complete" ? "Complete" : event.settings.status === "closed" ? "Closed" : event.settings.status === "announced" ? "Announced" : "In planning"}</span></div>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.2fr_0.8fr]"><div className="community-event-details"><p className="collaboration-eyebrow">The main event</p><h2 className="mt-4 font-display text-3xl font-black text-white">Valorant 5v5 Tournament</h2><p className="mt-5 max-w-3xl leading-8 text-steel">Bracket teams have five starters and can list one substitute. Solo players and team captains need to be in Xenon Discord.</p><p className="mt-4 max-w-3xl leading-8 text-steel">{collaborators[0].events[0].contribution}</p></div>
        <dl className="collaboration-event-facts">
          <div><dt>Tournament starts</dt><dd>{valorantTournamentSchedule(event.settings)}</dd></div>
          {event.settings.tournament?.preShowStartsAt ? <div><dt>1v1 pre-show</dt><dd><time dateTime={event.settings.tournament.preShowStartsAt}>{valorantScheduleTime(event.settings.tournament.preShowStartsAt, true)}</time></dd></div> : null}
          {checkIn.opensAt && checkIn.closesAt ? <div><dt>Captain check-in</dt><dd>Opens {valorantScheduleTime(checkIn.opensAt)}. {checkIn.onTimeClosesAt ? <>On-time check-in ends {valorantScheduleTime(checkIn.onTimeClosesAt)}. Late check-in ends {valorantScheduleTime(checkIn.closesAt)}.</> : <>Closes {valorantScheduleTime(checkIn.closesAt)}.</>}</dd></div> : null}
          <div><dt>Bracket</dt><dd>{bracket ? <Link className="collaboration-text-link" href={`/brackets/${bracket}`}>View tournament bracket</Link> : "Brackets coming soon"}</dd></div>
          <div><dt>Format</dt><dd>{event.settings.format || "Standard 5v5"}</dd></div>
          <div><dt>Organisers</dt><dd>{eventOrganisers(event.id, event.settings.organisers).join(", ")}</dd></div>
        </dl>
      </div>
      <div className="collaboration-event-options mt-10"><article><p className="collaboration-eyebrow">5v5 tournament</p><h3 className="mt-3 font-display text-2xl font-black text-white">{signup.lateRequestOpen ? "Late requests are open" : signup.open ? "Signups are open" : signup.available ? "Signups are closed" : "Signup status unavailable"}</h3><p className="mt-3 text-sm leading-7 text-steel">{signup.lateRequestOpen ? "Send a solo or team request by 5:00 p.m. SAST on 11 December. Organisers review each request before confirming a spot." : "Solo players and teams of up to five starters use the same form. Teams can include a logo for the broadcast."}</p><Link href={valorantTeamSignupPath} className="collaboration-text-link mt-3">{signupLabel}<span aria-hidden="true"> &rarr;</span></Link></article><article><p className="collaboration-eyebrow">A separate showcase</p><h3 className="mt-3 font-display text-2xl font-black text-white">Six-player 1v1 pre-show</h3><p className="mt-3 text-sm leading-7 text-steel">Use the separate interest form for a chance to be one of six players selected for the showcase.</p><Link href="/events/valorant/pre-show" className="collaboration-text-link mt-3">{active && event.settings.registrationOpen ? "Register 1v1 pre-show interest" : "View 1v1 pre-show details"}<span aria-hidden="true"> &rarr;</span></Link></article></div>
      {!event.available ? <p className="community-notice mt-6" role="status">Live event details are temporarily unavailable. Voting and registration remain disabled.</p> : null}
      {event.settings.links.length ? <nav aria-label="Related event links" className="mt-6 flex flex-wrap gap-5">{event.settings.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="collaboration-text-link">{link.label}<span aria-hidden="true"> &#8599;</span></a>)}</nav> : null}
      <EventCollaborators eventId={event.id} />
      <div className="mt-8 flex flex-wrap items-center gap-6"><Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">Join Xenon Discord</Button><Link href="/collaborations" className="collaboration-text-link">Explore our collaborations<span aria-hidden="true"> &rarr;</span></Link><Link href="/obs" className="collaboration-text-link">OBS Stream Links<span aria-hidden="true"> &rarr;</span></Link></div>
    </div></section><Footer /></main>;
}
