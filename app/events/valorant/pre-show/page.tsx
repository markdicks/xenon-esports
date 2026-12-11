import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { publicCommunityEvent } from "@/lib/community-events";
import { valorantEventId } from "@/lib/community-contract";
import { PreShowForm } from "./PreShowForm";
import { EventCollaborators } from "@/components/collaborations/EventCollaborators";
import { valorantScheduleTime } from "@/lib/valorant-team-contract";
import { preShowCheckInClosesAt, preShowCheckInOpensAt, preShowFirstGameAt, preShowGameMinutes } from "@/lib/valorant-pre-show-contract";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Valorant 1v1 Pre-Show | Xenon Esports", description: "Register interest for a chance to be one of six selected players in Xenon's exclusive Valorant 1v1 showcase.", alternates: { canonical: "/events/valorant/pre-show" }, openGraph: { title: "Xenon Valorant - 1v1 Pre-Show", description: "Six selected players. Register your interest when applications open.", images: ["/branding/logoXE.webp"] } };
export default async function PreShowPage() {
  const event = await publicCommunityEvent(valorantEventId);
  const preShowStart = event.settings.tournament?.preShowStartsAt;
  return <main className="xenon-shell collab-event min-h-screen"><Navbar /><section className="px-5 py-12 sm:px-8 sm:py-20"><div className="mx-auto max-w-3xl"><Link href="/events/valorant" className="text-sm font-bold text-ion hover:underline">Xenon x PPP / Valorant event</Link>
    <p className="mt-9 font-display text-xs font-bold uppercase text-ion">Xenon x Powerpuff Potatoes / December community event</p><h1 className="mt-4 font-display text-4xl font-black leading-tight text-white sm:text-6xl">Valorant 1v1 Pre-Show.</h1>
    {preShowStart ? <p className="mt-4 font-bold text-white">Pre-show broadcast · <time dateTime={preShowStart}>{valorantScheduleTime(preShowStart, true)}</time></p> : null}
    <p className="mt-5 text-lg leading-8 text-steel">Put your name forward for the 1v1 showcase. Organisers will select six players from the people who register interest.</p>
    <p className="mt-4 leading-7 text-steel">Selected players can check in using <code>/preshow-check-in</code> in Xenon Discord on Saturday, 12 December, from <time dateTime={preShowCheckInOpensAt}>13:00</time> to <time dateTime={preShowCheckInClosesAt}>13:30</time> SAST. The bot shows your game time after check-in.</p>
    <p className="mt-2 leading-7 text-steel">Game 1 starts at <time dateTime={preShowFirstGameAt}>14:15 SAST</time>. Each game is scheduled for {preShowGameMinutes} minutes.</p>
    <p className="mt-5 leading-7 text-steel">To enter the main tournament, <Link href="/events/valorant/signup" className="font-bold text-ion underline underline-offset-4">sign up for the 5v5 as a solo player or team</Link>.</p>
    <PreShowForm initial={event} />
    <EventCollaborators eventId={event.id} />
  </div></section><Footer /></main>;
}
