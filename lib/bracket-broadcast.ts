import type { BracketState, ResolvedMatch } from "@/lib/bracket-contract";

type BroadcastPage = { heading: string; matches: ResolvedMatch[] };
type BroadcastRound = BroadcastPage & { lane: ResolvedMatch["lane"]; round: number; title: string };

export function broadcastRounds(matches: ResolvedMatch[], format: BracketState["format"]): BroadcastRound[] {
  const rounds = new Map<string, BroadcastRound>();
  const lastUpperRound = matches.reduce((last, match) => match.lane === "upper" ? Math.max(last, match.round) : last, 0);
  for (const match of matches) {
    if (!match.needed) continue;
    const key = `${match.lane}-${match.round}`;
    if (!rounds.has(key)) {
      const heading = match.lane === "final" ? match.label
        : format === "single" ? match.round === lastUpperRound ? "Final" : `Round ${match.round}`
        : `${match.lane === "upper" ? "Upper" : "Lower"} bracket · Round ${match.round}`;
      const title = match.lane === "final" || (match.lane === "upper" && match.round === lastUpperRound) || match.label === "Lower final"
        ? match.label : `Round ${match.round}`;
      rounds.set(key, { heading, title, lane: match.lane, round: match.round, matches: [] });
    }
    rounds.get(key)!.matches.push(match);
  }
  return Array.from(rounds.values());
}

export function broadcastPages(matches: ResolvedMatch[], format: BracketState["format"]): BroadcastPage[] {
  return broadcastRounds(matches, format).flatMap(({ heading, matches }) =>
    Array.from({ length: Math.ceil(matches.length / 4) }, (_, index) => ({ heading, matches: matches.slice(index * 4, index * 4 + 4) })));
}
