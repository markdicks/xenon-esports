import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { publicCommunityEvent } from "@/lib/community-events";
import { tournamentCheckInWindow, valorantEventId } from "@/lib/community-contract";
import { valorantLateRequestsCloseAt, valorantRegistrationDeadline, valorantScheduleTime, valorantTournamentSchedule, valorantTeamSignupPath } from "@/lib/valorant-team-contract";
import { publicTeamSignupStatus } from "@/lib/valorant-teams";
import { TeamSignupForm } from "./TeamSignupForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Valorant 5v5 Signup | Xenon Esports",
  description: "Check solo and team entry availability for the Xenon x PPP Valorant tournament.",
  alternates: { canonical: valorantTeamSignupPath },
};

export default async function ValorantTeamSignupPage() {
  const [event, signup] = await Promise.all([publicCommunityEvent(valorantEventId, false), publicTeamSignupStatus()]);
  const deadline = valorantRegistrationDeadline(event.settings.tournament);
  const checkIn = tournamentCheckInWindow(event.settings);
  return <main className="xenon-shell collab-event min-h-screen">
    <Navbar />
    <section className="px-5 py-12 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <Link href="/events/valorant" className="text-sm font-bold text-ion hover:underline">← Valorant event</Link>
        <p className="mt-8 font-display text-xs font-bold uppercase text-ion">Xenon x Powerpuff Potatoes</p>
        <h1 className="mt-3 font-display text-4xl font-black leading-tight text-white sm:text-6xl">{signup.lateRequestOpen ? "Request a late Valorant 5v5 spot" : "Valorant 5v5 signup"}</h1>
        <p className="mt-4 font-bold text-white">{valorantTournamentSchedule(event.settings)}</p>
        {signup.lateRequestOpen ? <p className="mt-3 leading-7 text-steel">Request a spot as a solo player or team by <time dateTime={valorantLateRequestsCloseAt}>5:00 p.m. SAST on 11 December</time>. Organisers will review each request before confirming any spot.</p>
          : <>{deadline ? <p className="mt-2 text-steel">Team registration {signup.open ? "closes" : "closed"} {deadline}.</p> : null}
            <p className="mt-3 leading-7 text-steel">Use the same form for solo entries and teams with up to five starters and one optional substitute.</p></>}
        <p className="mt-2 text-sm leading-6 text-steel">Playing solo? Organisers can group solo players into teams or fill open starter spots. Keep your reference to update optional details later.</p>
        <p className="mt-2 text-sm leading-6 text-steel">Looking for the showcase? <Link href="/events/valorant/pre-show" className="font-bold text-ion underline underline-offset-4">View the separate 1v1 pre-show</Link>.</p>
        {checkIn.closesAt ? <p className="mt-3 leading-7 text-steel">
          {checkIn.onTimeClosesAt ? <>On-time captain check-in ends {valorantScheduleTime(checkIn.onTimeClosesAt)}. Late check-in ends {valorantScheduleTime(checkIn.closesAt)}.</> : <>Captain check-in closes {valorantScheduleTime(checkIn.closesAt)}.</>}{" "}
          {checkIn.opensAt ? <>Use <code>/tournament-check-in</code> in Xenon Discord from {valorantScheduleTime(checkIn.opensAt)}.</> : "The opening time will be announced."}
        </p> : null}
        <TeamSignupForm />
      </div>
    </section>
    <Footer />
  </main>;
}
