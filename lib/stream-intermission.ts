import type { Entrant, ResolvedMatch } from "@/lib/bracket-contract";
import type { EventId } from "@/lib/community-contract";

export type IntermissionMatchup = {
  label: string;
  bestOf: number;
  status: "next" | "between-maps";
  map: { number: number; name: string } | null;
  score: ResolvedMatch["score"];
  teams: [{ name: string; logoUrl: string | null }, { name: string; logoUrl: string | null }];
};

export type IntermissionDetails = {
  eventId: EventId;
  title: string;
  rehearsal: boolean;
  matchup: IntermissionMatchup | null;
};

export function streamTeam(id: string, team: Entrant | null, fallback: string) {
  if (!team) return { name: fallback, logoUrl: null };
  const query = new URLSearchParams({ team: team.name });
  return { name: team.name, logoUrl: `/api/brackets/${id}/team-logos/${team.seed}?${query}` };
}
