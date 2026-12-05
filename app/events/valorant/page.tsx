import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/Button";
import { CollaborationHero } from "@/components/collaborations/CollaborationHero";
import { EventCollaborators } from "@/components/collaborations/EventCollaborators";
import { collaborators, eventOrganisers } from "@/data/collaborations";
import { publicCommunityEvent } from "@/lib/community-events";
import { valorantEventId } from "@/lib/community-contract";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { valorantTeamSignupPath, valorantTournamentDate, valorantTournamentTime } from "@/lib/valorant-team-contract";
import { publicTeamSignupStatus } from "@/lib/valorant-teams";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Xenon x PPP | December Valorant Event",
  description: "Sign up solo or enter a full or partial roster for the Xenon x PPP Valorant tournament.",
  alternates: { canonical: "/events/valorant" },
  openGraph: { title: "Xenon x PPP - Valorant", description: "Two communities. One shared Valorant event. Where community comes first.", images: [collaborators[0].artwork] },
};
export default async function ValorantEventPage() {
  const [event, signup] = await Promise.all([publicCommunityEvent(valorantEventId, false), publicTeamSignupStatus()]);
  const active = event.available && !["closed", "complete"].includes(event.settings.status);
  return <main className="xenon-shell collab-event min-h-screen"><Navbar />
    <CollaborationHero eyebrow="December 2026 / Valorant / Event collaboration" title="Xenon x PPP" artwork={collaborators[0].artwork} artworkAlt={collaborators[0].artworkAlt} logo={collaborators[0].logo}>
      <p className="collaboration-slogan">Two communities. One shared event.</p>
      <p className="collaboration-hero-description">Xenon and Powerpuff Potatoes are hosting a 5v5 Valorant tournament. Sign up solo or bring a team.</p>
      <div className="collaboration-actions"><Button href={valorantTeamSignupPath}>{signup.open ? "Sign up for Valorant" : "Signup details"}</Button><Link href="/events/valorant/pre-show" className="collaboration-text-link">1v1 pre-show</Link></div>
    </CollaborationHero>
    <section className="px-5 py-10 sm:px-8 sm:py-14"><div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-4"><Link href="/events" className="collaboration-text-link">All December events<span aria-hidden="true"> &rarr;</span></Link><span className="collaboration-status">{event.settings.status === "complete" ? "Complete" : event.settings.status === "closed" ? "Closed" : event.settings.status === "announced" ? "Announced" : "In planning"}</span></div>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.2fr_0.8fr]"><div className="community-event-details"><p className="collaboration-eyebrow">The main event</p><h2 className="mt-4 font-display text-3xl font-black text-white">Valorant 5v5 Tournament</h2><p className="mt-5 max-w-3xl leading-8 text-steel">Solo players and partial teams can sign up now. Teams enter the bracket when they have five starters and can list one substitute. You or your captain must be in Xenon Discord.</p><p className="mt-4 max-w-3xl leading-8 text-steel">{collaborators[0].events[0].contribution}</p></div>
        <dl className="collaboration-event-facts"><div><dt>Date / time</dt><dd>{valorantTournamentDate(event.settings.startsAt, event.settings.tournament)} · {valorantTournamentTime(event.settings)}</dd></div><div><dt>Format</dt><dd>{event.settings.format || "Standard 5v5"}</dd></div><div><dt>Organisers</dt><dd>{eventOrganisers(event.id, event.settings.organisers).join(", ")}</dd></div></dl>
      </div>
      <div className="collaboration-event-options mt-10"><article><p className="collaboration-eyebrow">Tournament signup</p><h3 className="mt-3 font-display text-2xl font-black text-white">{signup.open ? "Signups are open" : signup.available ? "Signups are closed" : "Signup status unavailable"}</h3><p className="mt-3 text-sm leading-7 text-steel">Register the players you have now. Teams can include a logo for the broadcast.</p><Link href={valorantTeamSignupPath} className="collaboration-text-link mt-3">{signup.open ? "Sign up for Valorant" : "View signup details"}<span aria-hidden="true"> &rarr;</span></Link></article><article><p className="collaboration-eyebrow">A separate showcase</p><h3 className="mt-3 font-display text-2xl font-black text-white">Six-player 1v1 pre-show</h3><p className="mt-3 text-sm leading-7 text-steel">Players can put their names forward while registration is open. Organisers will select six players.</p><Link href="/events/valorant/pre-show" className="collaboration-text-link mt-3">{active && event.settings.registrationOpen ? "Register Interest" : "View pre-show details"}<span aria-hidden="true"> &rarr;</span></Link></article></div>
      {!event.available ? <p className="community-notice mt-6" role="status">Live event details are temporarily unavailable. Voting and registration remain disabled.</p> : null}
      {event.settings.links.length ? <nav aria-label="Related event links" className="mt-6 flex flex-wrap gap-5">{event.settings.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="collaboration-text-link">{link.label}<span aria-hidden="true"> &#8599;</span></a>)}</nav> : null}
      <EventCollaborators eventId={event.id} />
      <div className="mt-8 flex flex-wrap items-center gap-6"><Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">Join Xenon Discord</Button><Link href="/collaborations" className="collaboration-text-link">Explore our collaborations<span aria-hidden="true"> &rarr;</span></Link></div>
    </div></section><Footer /></main>;
}
