import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { publicCommunityEvent } from "@/lib/community-events";
import { valorantEventId } from "@/lib/community-contract";
import { valorantTournamentDate, valorantTeamSignupPath } from "@/lib/valorant-team-contract";
import { TeamSignupForm } from "./TeamSignupForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Valorant 5v5 Team Signup | Xenon Esports",
  description: "Register a team of five for the Xenon x PPP Valorant tournament.",
  alternates: { canonical: valorantTeamSignupPath },
};

export default async function ValorantTeamSignupPage() {
  const event = await publicCommunityEvent(valorantEventId, false);
  return <main className="xenon-shell collab-event min-h-screen">
    <Navbar />
    <section className="px-5 py-12 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <Link href="/events/valorant" className="text-sm font-bold text-ion hover:underline">← Valorant event</Link>
        <p className="mt-8 font-display text-xs font-bold uppercase text-ion">Xenon x Powerpuff Potatoes</p>
        <h1 className="mt-3 font-display text-4xl font-black leading-tight text-white sm:text-6xl">Register your Valorant team</h1>
        <p className="mt-4 font-bold text-white">{valorantTournamentDate(event.settings.startsAt)} · Time to be announced (SAST)</p>
        <p className="mt-3 leading-7 text-steel">One person can register all five players. Your captain needs to be in the Xenon Discord.</p>
        <TeamSignupForm />
      </div>
    </section>
    <Footer />
  </main>;
}
