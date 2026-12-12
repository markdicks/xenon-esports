import { broadcastPages } from "@/lib/bracket-broadcast";
import type { BracketState, Entrant, ResolvedMatch } from "@/lib/bracket-contract";
import type { VetoSummary } from "@/lib/tournament-veto";

export const intermissionStreams = ["1", "2"] as const;
export type IntermissionStream = (typeof intermissionStreams)[number];
export type IntermissionAssignments = Record<IntermissionStream, string | null>;
export type IntermissionView = "intermission" | "animated-intermission" | "stream-lineup";

export function isIntermissionStream(value: string | null): value is IntermissionStream {
  return value === "1" || value === "2";
}

export function otherIntermissionStream(stream: IntermissionStream): IntermissionStream {
  return stream === "1" ? "2" : "1";
}

export function canShowIntermissionMatch(match: ResolvedMatch): match is ResolvedMatch & { teamA: Entrant; teamB: Entrant } {
  return match.needed && match.ready && !match.complete && !match.autoAdvance && !match.withdrawal
    && match.teamA !== null && match.teamB !== null;
}

export type IntermissionMatchup = {
  label: string;
  bestOf: number;
  status: "next" | "between-maps";
  map: { number: number; name: string } | null;
  score: ResolvedMatch["score"];
  teams: [{ name: string; logoUrl: string | null }, { name: string; logoUrl: string | null }];
};

export type IntermissionResult = Pick<IntermissionMatchup, "label" | "bestOf" | "score" | "teams"> & { winner: "a" | "b" };

export type IntermissionDetails = {
  title: string;
  rehearsal: boolean;
  matchup: IntermissionMatchup | null;
  result?: IntermissionResult | null;
  veto?: VetoSummary | null;
  rotation?: { next: IntermissionMatchup | null; bracket: ReturnType<typeof intermissionBracket> };
  lineup?: { ongoingStream: IntermissionStream; next: { label: string; bestOf: number; teams: [string, string]; estimated: boolean } | null };
};

export function intermissionBracket(state: BracketState, matches: ResolvedMatch[], champion: Entrant | null) {
  const series = matches.filter((match) => match.needed && !match.autoAdvance);
  const provisional = Boolean(state.checkInSeeding && !state.checkInSeeding.finalizedAt);
  return {
    format: state.format, finalBestOf: state.finalBestOf, provisional, champion: champion?.name ?? null,
    teamCount: state.entrants.filter((team, index) => team && !state.withdrawnSeeds?.includes(index + 1)).length,
    completedSeries: series.filter((match) => match.complete).length,
    pages: broadcastPages(matches, state.format).map(({ heading, matches }) => ({ heading, matches: matches.map((match) => ({
      id: match.id, label: match.label, bestOf: match.bestOf, score: match.score,
      teams: [match.teamA?.name ?? match.sourceA, match.teamB?.name ?? match.sourceB] as const,
      winner: match.winner ? match.winner.seed === match.teamA?.seed ? "a" as const : "b" as const : null,
      status: match.walkover || match.withdrawal ? "Walkover" : match.autoAdvance ? "Bye" : match.complete ? "Final result" : null,
    })) })),
  };
}

export function streamTeam(id: string, team: Entrant | null, fallback: string) {
  if (!team) return { name: fallback, logoUrl: null };
  const query = new URLSearchParams({ team: team.name });
  return { name: team.name, logoUrl: `/api/brackets/${id}/team-logos/${team.seed}?${query}` };
}
