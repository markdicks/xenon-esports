import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { pollChoices, type PublicEvent } from "@/lib/community-contract";
import { valorantTeamSignupPath } from "@/lib/valorant-team-contract";

export function ValorantEventActions({ event, showResults = false }: { event: PublicEvent; showResults?: boolean }) {
  const active = event.available && !["closed", "complete"].includes(event.settings.status);
  const voting = active && event.settings.pollOpen;
  const registration = active && event.settings.registrationOpen;
  const results = showResults && event.available && !voting ? event.results : null;

  return (
    <div className="space-y-3">
      {event.available ? (
        <p className="text-sm leading-6 text-steel">
          {voting ? "Format voting is open. " : ""}
          {registration ? "1v1 pre-show interest is open." : "1v1 pre-show interest is closed."}
        </p>
      ) : <p className="text-sm leading-6 text-steel">Voting and 1v1 pre-show status are temporarily unavailable.</p>}
      {results ? (
        <dl className="grid max-w-xl gap-3 sm:grid-cols-2" aria-label="Recorded format vote results">
          {pollChoices.map((choice) => {
            const count = results.votes[choice.id];
            return <div key={choice.id} className="rounded-md border border-white/12 px-4 py-3">
              <dt className="text-sm text-steel">{choice.title}</dt>
              <dd className="mt-1 font-bold text-white">{count} {count === 1 ? "vote" : "votes"}</dd>
            </div>;
          })}
        </dl>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button href={valorantTeamSignupPath}>5v5 tournament signup</Button>
        {voting ? <Link href="/events/valorant/vote" className="inline-flex min-h-11 items-center text-sm font-bold text-ion hover:underline">Vote on the format</Link> : null}
        <Link href="/events/valorant/pre-show" className="inline-flex min-h-11 items-center text-sm font-bold text-ion hover:underline">{registration ? "Register 1v1 pre-show interest" : "1v1 pre-show details"}</Link>
        <Link href="/events/valorant" className="inline-flex min-h-11 items-center text-sm font-bold text-ion hover:underline">Event details</Link>
      </div>
    </div>
  );
}
