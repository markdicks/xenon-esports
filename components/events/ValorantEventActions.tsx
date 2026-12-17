import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { pollChoices, type PublicEvent } from "@/lib/community-contract";
import type { ValorantEventBracket } from "@/lib/valorant-event-bracket";

export function ValorantEventActions({ event, bracket, showResults = false }: {
  event: PublicEvent;
  bracket?: ValorantEventBracket | null;
  showResults?: boolean;
}) {
  const complete = Boolean(bracket?.result) || event.settings.status === "complete";
  const voting = !bracket && event.available && !complete && event.settings.status !== "closed" && event.settings.pollOpen;
  const results = showResults && event.available && !voting ? event.results : null;

  return (
    <div className="space-y-3">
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
        <Button href={!complete && bracket ? bracket.href : "/events/valorant"}>
          {complete ? "Tournament recap" : bracket ? "View tournament bracket" : "Event details"}
        </Button>
        {voting ? <Link href="/events/valorant/vote" className="inline-flex min-h-11 items-center text-sm font-bold text-ion hover:underline">Vote on the format</Link> : null}
      </div>
    </div>
  );
}
