import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { getDbPool } from "@/lib/db";
import { bracketStateSchema, resolveBracket, type BracketState, type ResolvedMatch } from "@/lib/bracket-contract";
import { valorantEventId } from "@/lib/community-contract";
import { publicCommunityEvent } from "@/lib/community-events";
import { vetoMaps, vetoSummary, type TournamentBroadcast, type VetoMatch } from "@/lib/tournament-veto";
import { buildTournamentSchedule, defaultTournamentSchedule, tournamentCountdowns, upcomingTournamentSlots, type TournamentScheduleConfig } from "@/lib/tournament-schedule";
import { canShowIntermissionMatch, intermissionBracket, otherIntermissionStream, streamTeam, type IntermissionAssignments, type IntermissionDetails, type IntermissionMatchup, type IntermissionResult, type IntermissionStream, type IntermissionView } from "@/lib/stream-intermission";
import type { RankWorkflow } from "@/lib/tournament-ranks";

export type TournamentSettings = {
  rehearsal: boolean; roles: string[]; captains: Record<string, string>;
  matches: Record<string, VetoMatch>; focus?: string; previous?: string;
  schedule?: TournamentScheduleConfig;
  matchStarts?: Record<string, string>;
  broadcastStart?: string;
  intermissionMatches?: IntermissionAssignments;
  rank?: RankWorkflow;
};

let initialization: Promise<void> | undefined;
export function ensureTournamentStorage() {
  initialization ??= (async () => {
    const db = getDbPool();
    try { await db.execute("SELECT bracket_id FROM event_tournament_admin LIMIT 0"); }
    catch (error) {
      if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") throw error;
      await db.query(await readFile(join(process.cwd(), "sql", "018_tournament_admin.sql"), "utf8"));
    }
  })().catch((error) => { initialization = undefined; throw error; });
  return initialization;
}

export function tournamentSettings(raw: unknown): TournamentSettings {
  return (typeof raw === "string" ? JSON.parse(raw) : raw) as TournamentSettings;
}

export async function tournamentScheduleConfig(settings: TournamentSettings) {
  if (settings.schedule) return settings.schedule;
  return defaultTournamentSchedule((await publicCommunityEvent(valorantEventId, false)).settings);
}

export function countdownTargets(state: BracketState, settings: TournamentSettings, schedule: ReturnType<typeof buildTournamentSchedule>, now: number) {
  const started = new Set(Object.keys(state.scores));
  for (const session of Object.values(settings.matches)) {
    if (session.started && !session.canceled) started.add(session.id);
  }
  return tournamentCountdowns(schedule, settings.broadcastStart ?? null, started, now);
}

function intermissionCandidates(settings: TournamentSettings, matches: ResolvedMatch[], schedule: ReturnType<typeof buildTournamentSchedule>, stream: IntermissionStream, now: number) {
  const available = new Map(matches.filter(canShowIntermissionMatch).map((match) => [match.id, match]));
  const other = settings.intermissionMatches?.[otherIntermissionStream(stream)];
  const scheduled = upcomingTournamentSlots(schedule, now)
    .filter((slot) => slot.lane === Number(stream) && slot.matchId !== other)
    .map((slot) => available.get(slot.matchId)).filter((match) => match !== undefined);
  const assigned = settings.intermissionMatches?.[stream];
  return { scheduled, selected: assigned ? available.get(assigned) : scheduled.find((match) => activeSession(settings, match)?.started) ?? scheduled[0] };
}

function activeSession(settings: TournamentSettings, match: ResolvedMatch) {
  const session = settings.matches[match.id];
  return session && !session.canceled && sameVetoTeams(session, match) ? session : null;
}

function intermissionMatchup(id: string, match: ResolvedMatch, session: VetoMatch | null): IntermissionMatchup {
  const mapIndex = session?.mapScores?.length ?? 0;
  const mapName = session ? vetoMaps(session)[mapIndex] : undefined;
  return { label: match.label, bestOf: match.bestOf, status: session?.started ? "between-maps" : "next",
    map: mapName ? { number: mapIndex + 1, name: mapName } : null, score: match.score,
    teams: [streamTeam(id, match.teamA, match.sourceA), streamTeam(id, match.teamB, match.sourceB)] };
}

function intermissionResultForStream(id: string, settings: TournamentSettings, matches: ResolvedMatch[], schedule: ReturnType<typeof buildTournamentSchedule>, stream: IntermissionStream): IntermissionResult | null {
  const assigned = settings.intermissionMatches?.[stream];
  const completed = new Map(matches.filter((match) => match.needed && match.complete && !match.autoAdvance && !match.withdrawal)
    .map((match) => [match.id, match]));
  const slot = assigned ? null : [...schedule.friday, ...schedule.saturday].findLast((entry) => entry.lane === Number(stream) && completed.has(entry.matchId));
  const match = completed.get(assigned || slot?.matchId || "");
  if (!match?.winner || !match.teamA || !match.teamB) return null;
  return { label: match.label, bestOf: match.bestOf, score: match.score, winner: match.winner.seed === match.teamA.seed ? "a" : "b",
    teams: [streamTeam(id, match.teamA, match.sourceA), streamTeam(id, match.teamB, match.sourceB)] };
}

function streamLineup(id: string, state: BracketState, settings: TournamentSettings, matches: ResolvedMatch[],
  schedule: ReturnType<typeof buildTournamentSchedule>, stream: IntermissionStream, now: number) {
  const byId = new Map(matches.map((match) => [match.id, match]));
  const belongsToStream = (slot: { lane: number; matchId: string }, channel: IntermissionStream) => slot.lane === Number(channel)
    && slot.matchId !== settings.intermissionMatches?.[otherIntermissionStream(channel)];
  const slots = upcomingTournamentSlots(schedule, now).filter((slot) => slot.status !== "completed");
  const playing = (match: ResolvedMatch) => Boolean(activeSession(settings, match)?.started || match.score.a !== null || match.score.b !== null);
  function currentFor(channel: IntermissionStream) {
    const pinned = settings.intermissionMatches?.[channel];
    return matches.find((match) => match.id === pinned && canShowIntermissionMatch(match))
      ?? [...schedule.friday, ...schedule.saturday].filter((slot) => belongsToStream(slot, channel)).map((slot) => byId.get(slot.matchId))
        .find((match) => match && canShowIntermissionMatch(match) && (playing(match) || (settings.focus === match.id && activeSession(settings, match))));
  }
  const ongoingStream = otherIntermissionStream(stream);
  const current = currentFor(ongoingStream);
  const localCurrent = currentFor(stream);
  const canPreview = (match?: ResolvedMatch): match is ResolvedMatch => Boolean(match?.needed && match.id !== current?.id && match.id !== localCurrent?.id
    && !match.complete && !match.autoAdvance && !match.withdrawal && !playing(match));
  const laneSlot = slots.find((slot) => belongsToStream(slot, stream) && canPreview(byId.get(slot.matchId)));
  const final = byId.get(schedule.finalMatchId);
  const next = laneSlot ? byId.get(laneSlot.matchId) : canPreview(final) ? final : undefined;
  // If feeders push kickoff past midnight the schedule may still have a projected start in overflow.
  const nextSlot = next && (laneSlot ?? slots.find((slot) => slot.matchId === next.id)
    ?? schedule.saturdayOverflow.find((slot) => slot.matchId === next.id));
  const session = next && activeSession(settings, next);
  const startsAt = nextSlot?.start;
  const notified = session && startsAt && session.sides.every((side) => Date.parse(side.noticeStartsAt ?? "") === Date.parse(startsAt));
  const details: IntermissionDetails = {
    title: state.name, rehearsal: settings.rehearsal,
    matchup: current ? { ...intermissionMatchup(id, current, activeSession(settings, current)),
      status: playing(current) ? "between-maps" : "next", score: { a: current.score.a ?? 0, b: current.score.b ?? 0 } } : null,
    lineup: { ongoingStream, next: next ? { label: next.label, bestOf: next.bestOf,
      teams: [next.teamA?.name ?? next.sourceA, next.teamB?.name ?? next.sourceB],
      estimated: !notified && (!nextSlot?.requestedStart || Date.parse(nextSlot.requestedStart) !== Date.parse(nextSlot.start)) } : null },
  };
  return { details, intermission: next && startsAt ? { startsAt, label: next.label, matchId: next.id } : null };
}

export async function publicTournamentCountdowns(id: string, includeIntermission = false, stream?: IntermissionStream, view?: IntermissionView) {
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT b.state, a.settings FROM event_brackets b
    JOIN event_tournament_admin a ON a.bracket_id = b.id WHERE b.id = ? AND b.published = 1 LIMIT 1`, [id]);
  if (!rows[0]) return null;
  const state = bracketStateSchema.parse(typeof rows[0].state === "string" ? JSON.parse(rows[0].state) : rows[0].state);
  const settings = tournamentSettings(rows[0].settings);
  const config = await tournamentScheduleConfig(settings);
  const { matches, champion } = resolveBracket(state);
  const schedule = buildTournamentSchedule(state, config, matches, settings.matchStarts);
  const serverTime = Date.now();
  const countdowns = countdownTargets(state, settings, schedule, serverTime);
  if (!includeIntermission) return { ...countdowns, serverTime };
  if (stream && view === "stream-lineup") return { ...countdowns, serverTime, ...streamLineup(id, state, settings, matches, schedule, stream, serverTime) };

  const animated = view === "animated-intermission";
  const candidates = stream ? intermissionCandidates(settings, matches, schedule, stream, serverTime) : null;
  const match = candidates ? candidates.selected
    : focusedMatch(settings, matches)?.match ?? matches.find((entry) => entry.id === countdowns.intermission?.matchId);
  const active = match ? activeSession(settings, match) : null;
  const matchup = match ? intermissionMatchup(id, match, active) : null;
  const details: IntermissionDetails = {
    title: state.name, rehearsal: settings.rehearsal,
    matchup,
    ...(stream ? { result: intermissionResultForStream(id, settings, matches, schedule, stream),
      ...(!animated ? { veto: active && active.expiresAt > serverTime ? vetoSummary(active) : null } : {}) } : {}),
  };
  if (animated && candidates) {
    const next = candidates.scheduled.find((entry) => entry.id !== match?.id && !activeSession(settings, entry)?.started);
    details.rotation = { next: matchup?.status === "next" ? matchup : next ? intermissionMatchup(id, next, activeSession(settings, next)) : null,
      bracket: intermissionBracket(state, matches, champion) };
  }
  const slot = match && [...schedule.friday, ...schedule.saturday].find((entry) => entry.matchId === match.id && entry.status !== "conditional");
  return { ...countdowns, serverTime, details,
    intermission: !active?.started && slot ? { startsAt: slot.start, label: slot.teams.join(" vs "), matchId: slot.matchId } : null };
}

export function sameVetoTeams(session: VetoMatch, match: ResolvedMatch) {
  return match.needed && match.ready && !match.autoAdvance && session.bestOf === match.bestOf
    && match.teamA?.seed === session.sides[0].seed && match.teamA?.name === session.sides[0].name
    && match.teamB?.seed === session.sides[1].seed && match.teamB?.name === session.sides[1].name;
}

function focusedMatch(settings: TournamentSettings, matches: ResolvedMatch[]) {
  const session = settings.focus && settings.matches[settings.focus];
  if (!session || session.canceled) return null;
  const match = matches.find((entry) => entry.id === session.id && !entry.complete && sameVetoTeams(session, entry));
  return match ? { match, session } : null;
}

export async function publicTournamentBroadcast(id: string, matches: ResolvedMatch[], state?: BracketState): Promise<TournamentBroadcast | undefined> {
  const [rows] = await getDbPool().execute<RowDataPacket[]>("SELECT settings FROM event_tournament_admin WHERE bracket_id = ?", [id]);
  if (!rows[0]) return undefined;
  const settings = tournamentSettings(rows[0].settings);
  const focus = focusedMatch(settings, matches);
  const current = focus ? vetoSummary(focus.session) : null;
  const previous = matches.find((match) => match.id === settings.previous && match.teamA && match.teamB && !match.autoAdvance
    && (match.score.a !== null || match.score.b !== null));
  const session = previous && settings.matches[previous.id];
  const mapScore = session?.mapScores?.at(-1);
  const name = session && mapScore ? vetoMaps(session)[session.mapScores!.length - 1] : null;
  const notified = matches.flatMap((match) => {
    const active = settings.matches[match.id];
    const startsAt = active?.sides[0].noticeStartsAt;
    return startsAt && !active.canceled && startsAt === active.sides[1].noticeStartsAt && sameVetoTeams(active, match)
      ? [{ id: match.id, startsAt }] : [];
  });
  let matchStarts: Record<string, string> | undefined;
  if (state && notified.length) {
    const schedule = buildTournamentSchedule(state, await tournamentScheduleConfig(settings), matches, settings.matchStarts);
    const currentStarts = new Map([...schedule.friday, ...schedule.saturday].map((slot) => [slot.matchId, slot.start]));
    const confirmed = notified.filter((match) => currentStarts.get(match.id) === match.startsAt);
    if (confirmed.length) matchStarts = Object.fromEntries(confirmed.map((match) => [match.id, match.startsAt]));
  }
  return { rehearsal: settings.rehearsal, current, previous: previous ? { teams: [previous.teamA!.name, previous.teamB!.name], score: previous.score,
    ...(name && mapScore ? { map: { name, ...mapScore } } : {}) } : null, ...(matchStarts ? { matchStarts } : {}) };
}
