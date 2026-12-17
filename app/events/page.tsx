import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/Button";
import { publicCommunityEvents } from "@/lib/community-events";
import { valorantEventId } from "@/lib/community-contract";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { EventCollaborators } from "@/components/collaborations/EventCollaborators";
import { publicTeamSignupStatus } from "@/lib/valorant-teams";
import { publicValorantEventBracket, valorantEventBracketDestination } from "@/lib/valorant-event-bracket";
import { valorantScheduleTime, valorantTeamSignupPath, valorantTournamentSchedule } from "@/lib/valorant-team-contract";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "December Community Events | Xenon Esports",
  description: "Follow the December Valorant 5v5 tournament, explore the separate 1v1 pre-show, and get updates on Rocket League.",
  alternates: { canonical: "/events" },
  openGraph: { title: "Xenon December Community Events", description: "Register for the Valorant 5v5 tournament or discover the separate six-player 1v1 pre-show.", url: "/events", images: [{ url: "/branding/logoXE.webp", alt: "Xenon Esports" }] },
};
export default async function EventsPage() {
  const [events, signup, bracket] = await Promise.all([publicCommunityEvents(), publicTeamSignupStatus(), publicValorantEventBracket()]);
  return <main className="xenon-shell min-h-screen"><Navbar /><section className="px-5 py-14 sm:px-8 sm:py-20"><div className="mx-auto max-w-7xl"><p className="font-display text-xs font-bold uppercase text-ion">December 2026 / Community</p><h1 className="mt-4 font-display text-5xl font-black leading-tight text-white sm:text-7xl">Xenon community events.</h1>
    <div className="mt-12 divide-y divide-white/10 border-t border-white/10">{events.map((event) => {
      const valorant = event.id === valorantEventId;
      const result = valorant ? bracket?.result : null;
      const complete = Boolean(result) || event.settings.status === "complete";
      const bracketDestination = valorant ? valorantEventBracketDestination(event, signup, bracket) : null;
      const preShowStart = valorant ? event.settings.tournament?.preShowStartsAt : null;
      const date = valorant ? valorantTournamentSchedule(event.settings)
        : event.settings.startsAt ? `${new Intl.DateTimeFormat("en-ZA", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(event.settings.startsAt))} SAST (UTC+2)` : "To be confirmed";
      const fields = [
        ["Date / time", date],
        ...(preShowStart ? [["1v1 pre-show", valorantScheduleTime(preShowStart, true)]] : []),
        ["Format", event.settings.format || (valorant ? "Standard 5v5" : "To be confirmed by organisers")],
        ["Organisers", event.settings.organisers.join(", ") || "To be confirmed"],
        ...(complete ? [] : [["Registration", valorant ? signup.lateRequestOpen ? "Late requests open until 5:00 p.m. SAST on 11 December" : signup.open ? "Team signup is open" : signup.available ? "Team signup is closed" : "Signup status unavailable" : "Not currently open"]]),
      ];
      return <article key={event.id} id={valorant ? "valorant" : "rocket-league"} className="grid gap-8 py-10 lg:grid-cols-[240px_1fr]">
        <div><p className="font-display text-2xl font-black text-ion">{event.game}</p>
          <p className="mt-3 text-sm text-steel">{complete ? "Complete" : bracketDestination ? "Bracket available" : { planning: "In planning", complete: "Complete", closed: "Closed", announced: "Announced" }[event.settings.status]}</p></div>
        <div className="community-event-details">
          <h2 className="font-display text-3xl font-black text-white">{valorant ? "Xenon x PPP Valorant Tournament" : event.settings.name}</h2>
          <p className="mt-4 max-w-3xl leading-7 text-steel">{result ? <><strong className="text-white">{result.champion}</strong> won the 5v5 tournament.</> : bracketDestination ? "Follow the 5v5 bracket for match times and scores." : valorant && !complete ? "The 5v5 is open to solo players and full or partial rosters. You or your captain must be in Xenon Discord." : event.settings.description}</p>
          <dl className="mt-6 grid gap-5 text-sm sm:grid-cols-2">{fields.map(([label, value]) => <div key={label}><dt className="font-bold text-white">{label}</dt><dd className="mt-2 text-steel">{value}</dd></div>)}</dl>
          {valorant ? <><div className="mt-6 flex flex-wrap gap-3">
            {complete ? <Button href="/events/valorant">Tournament recap</Button> : bracketDestination ? <Button href={bracketDestination}>View tournament bracket</Button> : <Button href={valorantTeamSignupPath}>{signup.lateRequestOpen ? "Request a late 5v5 spot" : signup.open ? "Sign up for the 5v5" : "5v5 signup details"}</Button>}
            <Link href="/events/valorant/pre-show" className="collaboration-text-link">Separate 1v1 pre-show</Link>
          </div>{!complete && !bracketDestination ? <Link href="/events/valorant" className="collaboration-text-link mt-3">Xenon x PPP: full Valorant event details<span aria-hidden="true"> &rarr;</span></Link> : null}<EventCollaborators eventId={event.id} /></>
            : <p className="mt-6 max-w-3xl text-sm leading-7 text-steel">{event.settings.participation}</p>}
          {event.settings.links.length ? <div className="mt-5 flex flex-wrap gap-5">{event.settings.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="text-sm font-bold text-ion hover:underline">{link.label}</a>)}</div> : null}
          {!event.available ? <p className="mt-5 text-sm text-steel">Live event details are temporarily unavailable.</p> : null}
        </div>
      </article>;
    })}</div><div className="mt-8 flex flex-wrap items-center gap-5"><Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer">Join Discord</Button><Link href="/join/interest" className="text-sm font-bold text-ion hover:underline">Help organise an event</Link></div>
  </div></section><Footer /></main>;
}
