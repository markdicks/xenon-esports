import { decemberValorantBracketId } from "@/data/events";
import { publicBracket, publicValorantBracketId } from "@/lib/brackets";
import { valorantEventId, type PublicEvent } from "@/lib/community-contract";

export type ValorantEventBracket = {
  href: string;
  result: {
    champion: string;
    runnerUp: string | null;
    finalLabel: string;
    finalScore: string | null;
    walkover: boolean;
    seriesPlayed: number;
  } | null;
};

export async function publicValorantEventBracket(): Promise<ValorantEventBracket | null> {
  try {
    let bracket = await publicBracket(decemberValorantBracketId);
    if (!bracket) {
      const listedId = await publicValorantBracketId();
      if (listedId && listedId !== decemberValorantBracketId) bracket = await publicBracket(listedId);
    }
    if (!bracket?.enabled || bracket.eventId !== valorantEventId || bracket.broadcast?.rehearsal) return null;

    const href = `/brackets/${bracket.id}`;
    if (!bracket.champion) return { href, result: null };

    const { champion, matches } = bracket;
    const final = matches.findLast((match) => match.needed && match.complete && match.winner?.id === champion.id);
    if (!final) return { href, result: null };
    const [winnerScore, loserScore] = final.teamA?.id === champion.id ? [final.score.a, final.score.b] : [final.score.b, final.score.a];
    return { href, result: {
      champion: champion.name,
      runnerUp: final.loser?.name ?? null,
      finalLabel: final.label,
      finalScore: !final.autoAdvance && winnerScore !== null && loserScore !== null ? `${winnerScore}–${loserScore}` : null,
      walkover: Boolean(final.walkover || final.withdrawal),
      seriesPlayed: matches.filter((match) => match.needed && match.complete && !match.autoAdvance).length,
    } };
  } catch {
    return null;
  }
}

export function valorantEventBracketDestination(event: PublicEvent, signup: { open: boolean; lateRequestOpen: boolean }, bracket: ValorantEventBracket | null) {
  if (!bracket || bracket.result || !event.available || event.settings.status !== "announced" || signup.open || signup.lateRequestOpen) return null;
  return bracket.href;
}
