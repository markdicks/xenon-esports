import type { Entrant, ResolvedMatch } from "@/lib/bracket-contract";
import type { VetoSummary } from "@/lib/tournament-veto";

export const intermissionStreams = ["1", "2"] as const;
export type IntermissionStream = (typeof intermissionStreams)[number];
export type IntermissionAssignments = Record<IntermissionStream, string | null>;

export function isIntermissionStream(value: string | null): value is IntermissionStream {
  return value === "1" || value === "2";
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
};

export function streamTeam(id: string, team: Entrant | null, fallback: string) {
  if (!team) return { name: fallback, logoUrl: null };
  const query = new URLSearchParams({ team: team.name });
  return { name: team.name, logoUrl: `/api/brackets/${id}/team-logos/${team.seed}?${query}` };
}
