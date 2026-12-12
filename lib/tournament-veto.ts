import { z } from "zod";

// Riot V26 Act 6 Competitive rotation, verified against patch 13.11 on 11 December 2026.
export const competitiveMaps = ["Abyss", "Bind", "Corrode", "Haven", "Lotus", "Summit", "Sunset"] as const;
export const valorantAgents = ["Astra", "Breach", "Brimstone", "Chamber", "Clove", "Cypher", "Deadlock", "Fade", "Gekko", "Harbor", "Hush", "Iso", "Jett", "KAY/O", "Killjoy", "Miks", "Neon", "Omen", "Phoenix", "Raze", "Reyna", "Sage", "Skye", "Sova", "Tejo", "Veto", "Viper", "Vyse", "Waylay", "Yoru"] as const;
const map = z.enum(competitiveMaps);
const agent = z.enum(valorantAgents);
const twoMaps = z.tuple([map, map]).refine(([a, b]) => a !== b, "Choose two different maps.");
const twoAgents = z.tuple([agent, agent]).refine(([a, b]) => a !== b, "Choose two different agents.");
export const vetoAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read") }).strict(),
  z.object({ action: z.literal("ready") }).strict(),
  z.object({ action: z.literal("ban"), map }).strict(),
  z.object({ action: z.literal("rank"), maps: twoMaps, agentVote: z.boolean() }).strict(),
  z.object({ action: z.literal("agents"), agents: twoAgents }).strict(),
]);
export type VetoAction = Exclude<z.infer<typeof vetoAction>, { action: "read" }>;
type MapName = z.infer<typeof map>;
type Agent = z.infer<typeof agent>;
export type VetoSide = {
  name: string; seed: number; captain: string; delivered?: boolean; ready?: boolean;
  noticeStartsAt?: string;
  ban?: MapName; picks?: [MapName, MapName]; agentVote?: boolean; agents?: [Agent, Agent];
};
export type VetoMatch = {
  id: string; label: string; bestOf: number; generation: string; expiresAt: number;
  sides: [VetoSide, VetoSide]; lobbyCode?: string; started?: boolean; canceled?: boolean;
  mapScores?: { a: number; b: number }[];
};

export function vetoPhase(match: VetoMatch): "ready" | "ban" | "rank" | "agents" | "complete" | "playing" | "canceled" {
  if (match.canceled) return "canceled";
  if (match.started) return "playing";
  if (!match.sides.every((side) => side.ready)) return "ready";
  if (!match.sides.every((side) => side.ban)) return "ban";
  if (!match.sides.every((side) => side.picks)) return "rank";
  if (match.sides.every((side) => side.agentVote) && !match.sides.every((side) => side.agents)) return "agents";
  return "complete";
}

export function availableVetoMaps(match: VetoMatch) {
  return competitiveMaps.filter((name) => !match.sides.some((side) => side.ban === name));
}

export function vetoMaps(match: VetoMatch) {
  const pool = availableVetoMaps(match);
  if (!match.sides[0].picks || !match.sides[1].picks) return [];
  const sides = [...match.sides].sort((a, b) => a.seed - b.seed);
  const rank = (side: VetoSide, name: MapName) => side.picks?.[0] === name ? 2 : side.picks?.[1] === name ? 1 : 0;
  const byPreference = [...pool].sort((a, b) => (rank(sides[0], b) + rank(sides[1], b)) - (rank(sides[0], a) + rank(sides[1], a))
    || rank(sides[0], b) - rank(sides[0], a));
  if (match.bestOf === 1) return byPreference.slice(0, 1);
  const chosen: MapName[] = [];
  for (let index = 0; index < match.bestOf - 1; index++) {
    const preferred = [...sides[index % 2].picks!, ...byPreference];
    chosen.push(preferred.find((name) => !chosen.includes(name))!);
  }
  return [...chosen, byPreference.find((name) => !chosen.includes(name))!];
}

export function applyVetoAction(match: VetoMatch, index: 0 | 1, action: VetoAction) {
  const side = match.sides[index];
  const same = action.action === "ready" ? side.ready
    : action.action === "ban" ? side.ban === action.map
    : action.action === "rank" ? JSON.stringify(side.picks) === JSON.stringify(action.maps) && side.agentVote === action.agentVote
    : JSON.stringify(side.agents) === JSON.stringify(action.agents);
  if (same) return false;
  const already = action.action === "ready" ? side.ready : action.action === "ban" ? side.ban : action.action === "rank" ? side.picks : side.agents;
  if (already || vetoPhase(match) !== action.action) throw Object.assign(new Error("That step has already finished or is waiting for the other captain."), { status: 409 });
  switch (action.action) {
    case "ready": side.ready = true; break;
    case "ban": side.ban = action.map; break;
    case "rank":
      if (action.maps.some((name) => !availableVetoMaps(match).includes(name))) throw Object.assign(new Error("Choose two maps that remain after the bans."), { status: 400 });
      side.picks = action.maps; side.agentVote = action.agentVote; break;
    case "agents": side.agents = action.agents; break;
  }
  return true;
}

export function vetoSummary(match: VetoMatch) {
  const revealBans = match.sides.every((side) => side.ban);
  const revealRanks = match.sides.every((side) => side.picks);
  const revealAgents = match.sides.every((side) => side.agents);
  return {
    id: match.id, label: match.label, bestOf: match.bestOf, phase: vetoPhase(match),
    sides: match.sides.map((side) => ({ name: side.name, ready: Boolean(side.ready), banned: Boolean(side.ban), ranked: Boolean(side.picks),
      agentsSubmitted: Boolean(side.agents), ban: revealBans ? side.ban : undefined, picks: revealRanks ? side.picks : undefined,
      agents: revealAgents ? side.agents : undefined })),
    maps: revealRanks ? vetoMaps(match) : [], agentBanEnabled: revealRanks ? match.sides.every((side) => side.agentVote) : undefined,
  };
}

export type VetoSummary = ReturnType<typeof vetoSummary>;
export type TournamentBroadcast = { rehearsal: boolean; current: VetoSummary | null;
  matchStarts?: Record<string, string>;
  previous: { teams: string[]; score: { a: number | null; b: number | null }; map?: { name: string; a: number; b: number } } | null };
export type CaptainPanel = { match: VetoSummary; side: 0 | 1; availableMaps: MapName[]; lobbyCode: string | null; rehearsal: boolean; finished: boolean };
