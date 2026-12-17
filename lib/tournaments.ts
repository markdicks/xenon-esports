import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getDbPool } from "@/lib/db";
import { applyBracketScore, applyBracketWalkover, bracketStateSchema, convertToDoubleElimination, disqualifyBracketTeam, lockCheckInSeeds, resolveBracket, type BracketState, type ResolvedMatch, type SeriesScore } from "@/lib/bracket-contract";
import { auditBracket, ensureBracketTables } from "@/lib/brackets";
import { communityError as fail } from "@/lib/community-security";
import { valorantEventId } from "@/lib/community-contract";
import { countdownTargets, ensureTournamentStorage, sameVetoTeams, tournamentScheduleConfig, tournamentSettings, type TournamentSettings } from "@/lib/tournament-storage";
import { applyVetoAction, availableVetoMaps, competitiveMaps, vetoMaps, vetoPhase, vetoSummary, type CaptainPanel, type VetoAction, type VetoMatch } from "@/lib/tournament-veto";
import { buildTournamentSchedule, scheduleDayForStart, type TournamentScheduleConfig } from "@/lib/tournament-schedule";
import { canShowIntermissionMatch, intermissionStreams, type IntermissionAssignments } from "@/lib/stream-intermission";

export type TournamentActor = { guildId: string; actorId: string; actorName: string; owner: boolean; communityManager: boolean; roleIds: string[] };
export type BracketRow = RowDataPacket & { id: string; guild_id: string; event_id: string; revision: string; state: unknown; published: number };
type Edit = { action: "roles"; roleIds: string[] } | { action: "captain"; team: string; captainId: string }
  | { action: "entrants"; revision: string; entrants: string[] } | { action: "sharing"; enabled: boolean }
  | { action: "convert-double"; revision: string }
  | { action: "prepare" | "veto-links" | "begin" | "focus" | "cancel"; matchId: string }
  | { action: "prepare-notice"; matchId: string; revision: string }
  | { action: "delivery"; matchId: string; generation: string; side: 0 | 1; scheduledNotice?: boolean; noticeStartsAt?: string }
  | { action: "lobby"; matchId: string; code: string } | { action: "score"; matchId: string; revision: string; score: SeriesScore; confirmReset: boolean }
  | { action: "map-result"; matchId: string; revision: string; game: number; score: { a: number; b: number }; confirmReset?: boolean }
  | { action: "walkover"; matchId: string; revision: string; winner: "a" | "b" | null; reason: string; confirmReset: boolean }
  | { action: "dq-preview" | "disqualify"; matchId: string; revision: string; side: "a" | "b"; reason?: string }
  | { action: "schedule"; revision: string; schedule: TournamentScheduleConfig }
  | { action: "match-start"; revision: string; matchId: string; startsAt: string | null }
  | { action: "broadcast-start"; revision: string; startsAt: string | null }
  | { action: "intermission-matches"; revision: string; matches: IntermissionAssignments }
  | { action: "overview" };

const decodeBracket = (raw: unknown) => bracketStateSchema.parse(typeof raw === "string" ? JSON.parse(raw) : raw);
export const visible = (actor: TournamentActor, settings: TournamentSettings) => actor.owner || actor.roleIds.some((role) => settings.roles.includes(role));
const mayManageRoles = (actor: TournamentActor, settings: TournamentSettings) => actor.owner || (actor.communityManager && visible(actor, settings));
const blankSettings = (rehearsal: boolean): TournamentSettings => ({ rehearsal, roles: [], captains: {}, matches: {} });

function matchRevision(match: ResolvedMatch, settings: TournamentSettings) {
  const session = settings.matches[match.id];
  return createHash("sha256").update(JSON.stringify([match.id, match.bestOf, match.ready, match.needed, match.teamA, match.teamB,
    match.score, match.walkover, match.withdrawal, session?.generation, session?.started, session?.canceled, session?.mapScores])).digest("base64url");
}

function assertResultRevision(row: BracketRow, match: ResolvedMatch | undefined, settings: TournamentSettings, revision: string) {
  if (revision !== row.revision && (!match || revision !== matchRevision(match, settings))) {
    fail("This match changed. Reload before saving its result.");
  }
}

export async function transaction<T>(operation: (c: PoolConnection) => Promise<T>) {
  await ensureBracketTables();
  await ensureTournamentStorage();
  const c = await getDbPool().getConnection();
  try { await c.beginTransaction(); const result = await operation(c); await c.commit(); return result; }
  catch (error) { await c.rollback(); throw error; }
  finally { c.release(); }
}

export async function rowFor(c: Pick<PoolConnection, "execute">, id: string, guildId?: string, lock = false) {
  const [rows] = await c.execute<BracketRow[]>(`SELECT id, guild_id, event_id, revision, state, published FROM event_brackets WHERE id = ?${guildId ? " AND guild_id = ?" : ""}${lock ? " FOR UPDATE" : ""}`,
  guildId ? [id, guildId] : [id]);
  if (!rows[0]) fail("Tournament unavailable.", 404);
  return rows[0];
}

export async function settingsFor(c: Pick<PoolConnection, "execute">, id: string, lock = false) {
  const [rows] = await c.execute<RowDataPacket[]>(`SELECT settings FROM event_tournament_admin WHERE bracket_id = ?${lock ? " FOR UPDATE" : ""}`, [id]);
  if (!rows[0]) fail("Tournament unavailable.", 404);
  return tournamentSettings(rows[0].settings);
}

async function save(c: PoolConnection, row: BracketRow, actor: TournamentActor, state: BracketState, settings: TournamentSettings) {
  await c.execute("UPDATE event_tournament_admin SET settings = ? WHERE bracket_id = ?", [JSON.stringify(settings), row.id]);
  await c.execute("UPDATE event_brackets SET state = ?, published = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE id = ?",
  [JSON.stringify(state), row.published, randomUUID(), actor.actorId, actor.actorName, row.id]);
}

export async function listTournaments(actor: TournamentActor) {
  await ensureBracketTables();
  await ensureTournamentStorage();
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT b.id, b.state, a.settings FROM event_brackets b
    LEFT JOIN event_tournament_admin a ON a.bracket_id = b.id WHERE b.guild_id = ? AND b.event_id = ? ORDER BY b.created_at DESC`, [actor.guildId, valorantEventId]);
  const entries = rows.filter((row) => row.settings && visible(actor, tournamentSettings(row.settings))).map((row) => ({
    id: String(row.id), name: decodeBracket(row.state).name, rehearsal: tournamentSettings(row.settings).rehearsal,
  }));
  const sources = actor.owner ? rows.filter((row) => !row.settings).map((row) => ({ id: String(row.id), name: decodeBracket(row.state).name })) : [];
  return { tournaments: entries, sources, owner: actor.owner };
}

export async function tournamentDetail(actor: TournamentActor, id: string) {
  await ensureTournamentStorage();
  const db = getDbPool();
  const row = await rowFor(db, id, actor.guildId);
  const settings = await settingsFor(db, row.id);
  if (!visible(actor, settings)) fail("Tournament unavailable.", 404);
  const state = decodeBracket(row.state);
  const [activity, scheduleConfig] = await Promise.all([readHistory(row.id, null), tournamentScheduleConfig(settings)]);
  const bracket = resolveBracket(state);
  const schedule = buildTournamentSchedule(state, scheduleConfig, bracket.matches, settings.matchStarts);
  return { id: row.id, revision: row.revision, state, ...bracket, published: Boolean(row.published), rehearsal: settings.rehearsal,
    schedule, broadcastStart: settings.broadcastStart ?? null, countdowns: countdownTargets(state, settings, schedule, Date.now()),
    intermissionMatches: settings.intermissionMatches ?? { "1": null, "2": null },
    intermissionOptions: bracket.matches.filter(canShowIntermissionMatch).map((match) => ({ id: match.id, label: match.label,
      teams: [match.teamA.name, match.teamB.name] })),
    matchRevisions: Object.fromEntries(bracket.matches.map((match) => [match.id, matchRevision(match, settings)])),
    roleIds: settings.roles, canManageRoles: mayManageRoles(actor, settings), captains: settings.captains, focus: settings.focus,
    sessions: Object.values(settings.matches).map((session) => ({ ...vetoSummary(session), delivered: session.sides.map((side) => Boolean(side.delivered)),
      mapScores: session.mapScores ?? [], lobbySaved: Boolean(session.lobbyCode) })),
    ...activity };
}

async function readHistory(id: string, before: number | null) {
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT actor_id, actor_name, operation, new_state, created_at, id FROM event_bracket_audit
    WHERE bracket_id = ? AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT 26`, [id, before, before]);
  return { history: rows.slice(0, 25).map((event) => {
    const detail = typeof event.new_state === "string" ? JSON.parse(event.new_state) : event.new_state;
    return { actor: String(event.actor_name), actorId: String(event.actor_id), action: String(event.operation), match: typeof detail?.matchId === "string" ? detail.matchId : null,
      team: typeof detail?.team === "string" ? detail.team : null,
      ...((["tournament_walkover", "tournament_disqualify"].includes(event.operation) && typeof detail?.reason === "string") ? { reason: detail.reason } : {}),
      at: new Date(event.created_at).toISOString() };
  }), historyNext: rows.length > 25 ? Number(rows[24].id) : null };
}

export async function tournamentHistory(actor: TournamentActor, id: string, before: number | null) {
  await ensureTournamentStorage();
  const db = getDbPool();
  const row = await rowFor(db, id, actor.guildId);
  if (!visible(actor, await settingsFor(db, id))) fail("Tournament unavailable.", 404);
  return readHistory(row.id, before);
}

export async function createRehearsal(actor: TournamentActor, requestId: string, name: string, sourceId?: string) {
  if (!actor.owner) fail("Only the server owner can create a test tournament.", 403);
  const findPrevious = async (db: Pick<PoolConnection, "execute">) => {
    const [previous] = await db.execute<RowDataPacket[]>(`SELECT b.id FROM event_brackets b JOIN event_tournament_admin a ON a.bracket_id = b.id
      WHERE b.guild_id = ? AND b.request_id = ?`, [actor.guildId, requestId]);
    return previous[0] ? { id: String(previous[0].id) } : null;
  };
  return transaction(async (c) => {
    const previous = await findPrevious(c);
    if (previous) return previous;
    const sourceRow = sourceId ? await rowFor(c, sourceId, actor.guildId) : null;
    if (sourceRow && sourceRow.event_id !== valorantEventId) fail("Choose a VALORANT bracket layout.", 400);
    const source = sourceRow ? decodeBracket(sourceRow.state) : null;
    const entrants = Array.from({ length: Math.min(source?.entrants.length || 4, 32) }, (_, i) => `Test Team ${i + 1}`);
    const state = bracketStateSchema.parse({ name, format: source?.format ?? "single", entrants,
      roundBestOf: Math.min(source?.roundBestOf ?? 1, 5), finalBestOf: Math.min(source?.finalBestOf ?? 3, 5), scores: {}, tournamentAdmin: true });
    const id = randomBytes(12).toString("hex");
    await c.execute(`INSERT INTO event_brackets (id, guild_id, event_id, request_id, revision, state, published, updated_by_discord_id, updated_by_name)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`, [id, actor.guildId, valorantEventId, requestId, randomUUID(), JSON.stringify(state), actor.actorId, actor.actorName]);
    await c.execute("INSERT INTO event_tournament_admin (bracket_id, settings) VALUES (?, ?)", [id, JSON.stringify(blankSettings(true))]);
    await auditBracket(c, id, actor, "rehearsal_created", null, { name });
    return { id };
  }).catch(async (error) => {
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      const previous = await findPrevious(getDbPool());
      if (previous) return previous;
    }
    throw error;
  });
}

export async function adoptTournament(actor: TournamentActor, id: string) {
  if (!actor.owner) fail("Only the server owner can enable Tournament Admin on an existing bracket.", 403);
  return transaction(async (c) => {
    const row = await rowFor(c, id, actor.guildId, true);
    const state = decodeBracket(row.state);
    if (state.tournamentAdmin) return { id };
    if (row.event_id !== valorantEventId) fail("Map vetoes are available for VALORANT brackets only.", 400);
    if (state.acceptingTeams) fail("Close team intake before enabling Tournament Admin.");
    if (state.roundBestOf > 5 || state.finalBestOf > 5) fail("Use best-of-one, three, or five with this map pool.");
    state.tournamentAdmin = true;
    const settings = blankSettings(false);
    if (state.acceptingTeams !== undefined) {
      const [teams] = await c.execute<RowDataPacket[]>("SELECT team_name, captain_id FROM valorant_teams WHERE bracket_id = ?", [id]);
      const reservedNames = new Set([...state.entrants, ...(state.checkInSeeding?.seedOrder ?? [])]);
      settings.captains = Object.fromEntries(teams.filter((team) => reservedNames.has(team.team_name)).map((team) => [team.team_name, String(team.captain_id)]));
    }
    await c.execute("INSERT INTO event_tournament_admin (bracket_id, settings) VALUES (?, ?)", [id, JSON.stringify(settings)]);
    await save(c, row, actor, state, settings);
    await auditBracket(c, id, actor, "tournament_admin_enabled", null, {});
    return { id };
  });
}

function playedMatch(state: BracketState, id: string) {
  const match = resolveBracket(state).matches.find((item) => item.id === id && item.ready && item.needed && !item.autoAdvance);
  if (!match?.teamA || !match.teamB) fail("This match needs two confirmed entrants before it can be managed.");
  return match as ResolvedMatch & { teamA: NonNullable<ResolvedMatch["teamA"]>; teamB: NonNullable<ResolvedMatch["teamB"]> };
}

function reconcileSessions(settings: TournamentSettings, state: BracketState) {
  const matches = resolveBracket(state).matches;
  for (const session of Object.values(settings.matches)) {
    if (!matches.some((match) => match.id === session.id && sameVetoTeams(session, match))) {
      session.canceled = true;
      delete session.lobbyCode;
      if (settings.focus === session.id) delete settings.focus;
    }
  }
}

export function signLink(id: string, session: VetoMatch, side: 0 | 1) {
  const secret = process.env.WEBSITE_BOT_TOKEN;
  if (!secret) fail("Captain links are temporarily unavailable.", 503);
  const fields = `${id}.${session.id}.${session.generation}.${side}`;
  const signature = createHmac("sha256", secret).update(`tournament-captain:${fields}:${session.sides[side].captain}`).digest("base64url");
  return `${fields}.${signature}`;
}

export async function scheduledMatchStart(state: BracketState, settings: TournamentSettings, matchId: string) {
  const config = await tournamentScheduleConfig(settings);
  const schedule = buildTournamentSchedule(state, config, undefined, settings.matchStarts);
  return [...schedule.friday, ...schedule.saturday].find((slot) => slot.matchId === matchId && slot.status === "ready")?.start;
}

export function startVeto(id: string, settings: TournamentSettings, match: ReturnType<typeof playedMatch>, actor: TournamentActor, captainIds?: readonly [string, string]) {
  if (match.complete || match.score.a !== null || match.score.b !== null) fail("This match already has a result or a score in progress.");
  const original = settings.matches[match.id];
  if (original && !original.canceled && sameVetoTeams(original, match) && original.expiresAt > Date.now()) return original;
  const captains = captainIds ?? [match.teamA, match.teamB].map((team) => settings.rehearsal ? actor.actorId : Object.hasOwn(settings.captains, team.name) ? settings.captains[team.name] : "");
  if (captains.some((captain) => !/^\d{17,20}$/.test(captain)) || (!settings.rehearsal && captains[0] === captains[1])) fail("Assign a different Discord captain to each team before sending links.");
  const session: VetoMatch = { id: match.id, label: match.label, bestOf: match.bestOf, generation: randomUUID(), expiresAt: Date.now() + 48 * 3600_000,
    sides: [{ name: match.teamA.name, seed: match.teamA.seed, captain: captains[0] }, { name: match.teamB.name, seed: match.teamB.seed, captain: captains[1] }] };
  signLink(id, session, 0);
  settings.matches[match.id] = session;
  if (settings.focus === match.id) delete settings.focus;
  return session;
}

function updateMapResult(session: VetoMatch | undefined, match: ResolvedMatch, edit: Extract<Edit, { action: "map-result" }>) {
  if (!session?.started || !sameVetoTeams(session, match)) fail("Choose a match with a recorded or active map.");
  const maps = vetoMaps(session);
  const played = session.mapScores ?? [];
  const index = edit.game - 1;
  const previousRounds = played[index];
  if (!maps[index] || index > played.length) fail("This map result changed. Reload the match before saving.");
  if (!previousRounds && (session.canceled || match.complete)) fail("Only an active match can record another map result.");
  if (!played.length && (match.score.a !== null || match.score.b !== null)) fail("Clear the manual series score before recording individual maps.");
  if (edit.score.a === edit.score.b) fail("A map score must have a winner.", 400);

  const mapScores = [...played];
  mapScores[index] = edit.score;
  const score = { a: 0, b: 0 };
  const winsNeeded = Math.ceil(match.bestOf / 2);
  const decidedAt = mapScores.findIndex((rounds) => ++score[rounds.a > rounds.b ? "a" : "b"] === winsNeeded);
  const removedMaps = decidedAt < 0 ? [] : maps.slice(decidedAt + 1, mapScores.length);
  if (removedMaps.length && !edit.confirmReset) fail("This correction ends the series earlier. Confirm removal of the later map scores before saving.");
  session.mapScores = decidedAt < 0 ? mapScores : mapScores.slice(0, decidedAt + 1);
  return { score, map: maps[index], previousRounds: previousRounds ?? null, removedMaps };
}

export async function editTournament(actor: TournamentActor, id: string, edit: Edit) {
  return transaction(async (c) => {
    const row = await rowFor(c, id, actor.guildId, true);
    const settings = await settingsFor(c, id, true);
    if (!visible(actor, settings)) fail("Tournament unavailable.", 404);
    let state = decodeBracket(row.state);
    if (["prepare", "veto-links", "prepare-notice", "begin", "score", "map-result", "walkover", "disqualify"].includes(edit.action)) lockCheckInSeeds(state);
    let deliveries;
    let scheduledStart: string | undefined;
    let detail: Record<string, unknown> = {};
    if (edit.action === "roles") {
      if (!mayManageRoles(actor, settings)) fail("Only the owner or an assigned Community Manager can manage tournament access.", 403);
      settings.roles = Array.from(new Set(edit.roleIds)).filter((role) => role !== actor.guildId);
      detail = { roleIds: settings.roles };
    } else if (edit.action === "sharing") {
      row.published = edit.enabled ? 1 : 0;
      if (!edit.enabled) state.listOnEventPage = false;
      detail = { enabled: edit.enabled };
    } else if (edit.action === "schedule") {
      if (row.revision !== edit.revision) fail("The tournament changed. Reload before saving its schedule.");
      settings.schedule = edit.schedule;
      detail = { ...edit.schedule };
    } else if (edit.action === "intermission-matches") {
      if (row.revision !== edit.revision) fail("The tournament changed. Refresh before assigning stream matchups.");
      const available = resolveBracket(state).matches.filter(canShowIntermissionMatch);
      for (const stream of intermissionStreams) {
        const matchId = edit.matches[stream];
        if (matchId && matchId !== settings.intermissionMatches?.[stream] && !available.some((match) => match.id === matchId)) {
          fail(`Choose a matchup with two confirmed teams for Stream ${stream}.`, 400);
        }
      }
      detail = { previous: settings.intermissionMatches ?? null, matches: edit.matches };
      settings.intermissionMatches = edit.matches;
    } else if (edit.action === "broadcast-start" || edit.action === "match-start") {
      if (row.revision !== edit.revision) fail("The tournament changed. Refresh before saving start times.");
      if (edit.action === "broadcast-start") {
        detail = { previousStart: settings.broadcastStart ?? null, startsAt: edit.startsAt };
        if (edit.startsAt) settings.broadcastStart = edit.startsAt;
        else delete settings.broadcastStart;
      } else {
        const match = resolveBracket(state).matches.find((item) => item.id === edit.matchId);
        const session = settings.matches[edit.matchId];
        if (!match || match.complete || state.scores[match.id] || (session?.started && !session.canceled)) fail("Choose a match that has not started.");
        const config = await tournamentScheduleConfig(settings);
        const schedule = buildTournamentSchedule(state, config, undefined, settings.matchStarts);
        const slots = [...schedule.friday, ...schedule.saturday, ...schedule.overflow, ...schedule.saturdayOverflow];
        if (edit.startsAt && !slots.some((item) => item.matchId === match.id)) fail("This match does not have a schedule slot.");
        if (edit.startsAt && !scheduleDayForStart(edit.startsAt, config)) fail("Choose a time on the tournament Friday or Saturday, before that day’s cutoff.", 400);
        settings.matchStarts ??= {};
        detail = { matchId: match.id, previousStart: settings.matchStarts[match.id] ?? null, startsAt: edit.startsAt };
        if (edit.startsAt) settings.matchStarts[match.id] = edit.startsAt;
        else delete settings.matchStarts[match.id];
      }
    } else if (edit.action === "convert-double") {
      if (row.revision !== edit.revision) fail("The tournament changed. Refresh it before converting the bracket.");
      state = convertToDoubleElimination(state);
      const labels = new Map(resolveBracket(state).matches.map((match) => [match.id, match.label]));
      for (const session of Object.values(settings.matches)) session.label = labels.get(session.id) ?? session.label;
      detail = { from: "single", to: "double" };
    } else if (edit.action === "captain") {
      if (!state.entrants.includes(edit.team) || !edit.team) fail("Choose an entrant in this tournament.", 400);
      if (Object.values(settings.matches).some((session) => !session.canceled && session.sides.some((side) => side.name === edit.team)
        && !resolveBracket(state).matches.find((item) => item.id === session.id)?.complete)) fail("Cancel the team’s open veto before changing its captain.");
      settings.captains = { ...settings.captains, [edit.team]: edit.captainId };
      detail = { team: edit.team, captain: edit.captainId };
    } else if (edit.action === "entrants") {
      if (row.revision !== edit.revision) fail("The bracket changed. Reload before saving seeds.");
      if (Object.keys(state.scores).length || Object.keys(state.walkovers ?? {}).length || Object.values(settings.matches).some((session) => !session.canceled)) fail("Seed changes are available before vetoes or results are recorded.");
      const entrants = edit.entrants.filter(Boolean);
      if (state.entrants.some((name) => name && !entrants.includes(name))) fail("Keep every existing entrant when changing seed order.", 400);
      if (state.checkInSeeding?.locked) fail("Match play has locked the check-in seed order.");
      if (state.checkInSeeding && entrants.some((name) => !state.entrants.includes(name))) {
        fail("Reorder the existing seeds here. Use team check-ins to update attendance.", 400);
      }
      if (state.withdrawnSeeds?.length) state.withdrawnSeeds = state.withdrawnSeeds.map((seed) => entrants.indexOf(state.entrants[seed - 1]) + 1);
      const parsed = bracketStateSchema.safeParse({ ...state, entrants });
      if (!parsed.success) fail("Choose at least two unique team names and preserve the bracket format’s seed limit.", 400);
      state = parsed.data;
      if (state.checkInSeeding) {
        let next = 0;
        state.checkInSeeding.seedOrder = state.checkInSeeding.seedOrder.map((name) => entrants.includes(name) ? entrants[next++] : name);
        state.checkInSeeding.seedOrder.push(...entrants.slice(next));
      }
      detail = { entrants };
    } else if (edit.action === "overview") {
      delete settings.focus;
    } else if (edit.action === "dq-preview" || edit.action === "disqualify") {
      if (state.acceptingTeams || row.revision !== edit.revision) fail("Close signups and reload the current bracket before disqualifying a team.");
      const result = disqualifyBracketTeam(state, edit.matchId, edit.side);
      if (edit.action === "dq-preview") return { team: result.team, replacement: result.replacement, feeder: result.feeder,
        cleared: result.cleared, reset: result.reset };
      detail = { matchId: edit.matchId, team: result.team, replacement: result.replacement, feeder: result.feeder,
        reason: edit.reason, cleared: result.cleared, reset: result.reset,
        previousScores: Object.fromEntries(result.cleared.map((matchId) => [matchId, state.scores[matchId] ?? state.walkovers?.[matchId]])) };
      state = result.state;
      for (const matchId of result.reset) {
        delete settings.matches[matchId];
        if (settings.rank?.reviews) delete settings.rank.reviews[matchId];
        if (settings.focus === matchId) delete settings.focus;
        if (settings.previous === matchId) delete settings.previous;
      }
      if (settings.intermissionMatches) for (const stream of intermissionStreams) {
        if (result.reset.some((id) => id === settings.intermissionMatches?.[stream])) settings.intermissionMatches[stream] = null;
      }
      reconcileSessions(settings, state);
    } else if (edit.action === "walkover") {
      assertResultRevision(row, resolveBracket(state).matches.find((match) => match.id === edit.matchId), settings, edit.revision);
      const result = applyBracketWalkover(state, edit.matchId, edit.winner);
      if (result.cleared.length && !edit.confirmReset) fail("This walkover changes later results. Confirm the reset before saving.");
      state = result.state;
      reconcileSessions(settings, state);
      const updated = resolveBracket(state).matches.find((match) => match.id === edit.matchId);
      detail = { matchId: edit.matchId, team: edit.winner ? updated?.winner?.name : null, reason: edit.reason, cleared: result.cleared };
    } else {
      const match = playedMatch(state, edit.matchId);
      detail = { matchId: match.id };
      if (edit.action === "score" || edit.action === "map-result") {
        assertResultRevision(row, match, settings, edit.revision);
        const session = settings.matches[match.id];
        let score: SeriesScore = edit.score;
        if (edit.action === "map-result") {
          const result = updateMapResult(session, match, edit);
          score = result.score;
          detail = { ...detail, map: result.map, rounds: edit.score, previousRounds: result.previousRounds, removedMaps: result.removedMaps };
        } else if (session?.mapScores?.length) {
          if (score.a === match.score.a && score.b === match.score.b) return { success: true, rehearsal: settings.rehearsal };
          if (!edit.confirmReset) fail("Confirm that changing the series score clears the saved map scores.");
          delete session.mapScores;
        }
        const result = applyBracketScore(state, match.id, score);
        if (result.cleared.length && !edit.confirmReset) fail("This correction changes later bracket results. Confirm the reset before saving.");
        state = result.state;
        reconcileSessions(settings, state);
        settings.previous = match.id;
        if (settings.focus === match.id) delete settings.focus;
        detail = { ...detail, previousScore: match.score, score, cleared: result.cleared };
      } else if (edit.action === "prepare" || edit.action === "prepare-notice" || edit.action === "veto-links") {
        const current = settings.matches[match.id];
        if (edit.action === "prepare-notice") {
          if (row.revision !== edit.revision) fail("The tournament changed. Refresh the schedule before messaging captains.");
          if (current?.started && !current.canceled) fail("This match has already started.");
          scheduledStart = await scheduledMatchStart(state, settings, match.id);
          if (!scheduledStart) fail("Save a scheduled start time before messaging captains.");
          detail = { ...detail, startsAt: scheduledStart };
        }
        if (match.complete) fail("This match already has a result.");
        const existing = edit.action === "veto-links" && current && !current.canceled && sameVetoTeams(current, match) && current.expiresAt > Date.now();
        if (edit.action === "veto-links" && !existing && current?.started && !current.canceled) fail("The captain links for this match have expired.");
        const session = existing ? current : startVeto(id, settings, match, actor);
        if (settings.rehearsal && edit.action !== "veto-links") {
          session.sides.forEach((side) => { side.delivered = true; });
          if (edit.action === "prepare") settings.focus ??= session.id;
        }
        deliveries = ([0, 1] as const).map((side) => ({ side, captain: session.sides[side].captain, name: session.sides[side].name,
          delivered: Boolean(session.sides[side].delivered), token: signLink(id, session, side) }));
      } else {
        const session = settings.matches[match.id];
        if (!session || session.canceled || !sameVetoTeams(session, match) || match.complete) fail("Open an active veto for this match first.");
        switch (edit.action) {
          case "delivery": {
            if (session.generation !== edit.generation || settings.rehearsal) fail("That captain link was replaced.");
            const captain = session.sides[edit.side];
            if (edit.scheduledNotice && edit.noticeStartsAt) {
              const currentStart = await scheduledMatchStart(state, settings, match.id);
              if (currentStart !== edit.noticeStartsAt) fail("The match time changed. Message the captains with the updated time.");
              captain.noticeStartsAt = currentStart;
              detail.noticeStartsAt = currentStart;
            }
            captain.delivered = true;
            if (!edit.scheduledNotice && session.sides.every((side) => side.delivered)) settings.focus ??= session.id;
            detail.team = captain.name;
            break;
          }
          case "lobby":
            if (settings.rehearsal && edit.code && !/^TEST[-A-Z0-9]*$/i.test(edit.code)) fail("Use a dummy lobby code starting with TEST in a rehearsal.", 400);
            session.lobbyCode = edit.code || undefined;
            detail = { ...detail, saved: Boolean(edit.code) }; break;
          case "begin":
            if (!["complete", "playing"].includes(vetoPhase(session)) || !session.lobbyCode) fail("Complete the veto and save a lobby code first.");
            session.started = true; settings.focus = match.id; break;
          case "focus":
            if (!session.sides.every((side) => side.delivered)) fail("Send both captain links before showing the match on stream.");
            settings.focus = match.id; break;
          case "cancel":
            session.canceled = true; delete session.lobbyCode;
            if (settings.focus === match.id) delete settings.focus;
            if (settings.rank?.reviews?.[match.id]) {
              (settings.rank.paused ??= {})[match.id] = true;
              delete settings.rank.reviews[match.id];
            }
        }
      }
    }
    await save(c, row, actor, state, settings);
    await auditBracket(c, id, actor, `tournament_${edit.action}`, null, detail);
    const prepared = edit.action === "prepare" || edit.action === "prepare-notice" || edit.action === "veto-links" ? settings.matches[edit.matchId] : undefined;
    return { success: true, rehearsal: settings.rehearsal, ...(prepared ? { generation: prepared.generation, matchLabel: prepared.label, name: state.name, deliveries } : {}),
      ...(scheduledStart ? { startsAt: scheduledStart } : {}) };
  });
}

export const captainTokenPattern = /^[a-f0-9]{24}\.[a-z][a-z0-9-]{0,31}\.[a-f0-9-]{36}\.[01]\.[A-Za-z0-9_-]{43}$/;

export async function captainTournament(token: string, action: VetoAction | { action: "read" }): Promise<CaptainPanel> {
  if (!captainTokenPattern.test(token)) fail("This captain link is unavailable.", 404);
  const [id, matchId, generation, slot] = token.split(".");
  const side = slot === "0" ? 0 : 1;
  return transaction(async (c) => {
    const write = action.action !== "read";
    const row = await rowFor(c, id, undefined, write);
    const settings = await settingsFor(c, id, write);
    const session = settings.matches[matchId];
    if (!session || session.canceled || session.generation !== generation || session.expiresAt <= Date.now()) fail("This captain link expired or was replaced.", 404);
    if (!timingSafeEqual(Buffer.from(signLink(id, session, side)), Buffer.from(token))) fail("This captain link is unavailable.", 404);
    const state = decodeBracket(row.state);
    const match = playedMatch(state, matchId);
    if (!sameVetoTeams(session, match)) fail("This match changed. Ask an organiser for a new link.", 404);
    if (write) {
      if (match.complete) fail("The result for this match has already been recorded.");
      if (applyVetoAction(session, side, action)) {
        const team = session.sides[side];
        const actor = { guildId: row.guild_id, actorId: team.captain, actorName: `${team.name.slice(0, 100)} captain`, owner: false, communityManager: false, roleIds: [] };
        await save(c, row, actor, state, settings);
        await auditBracket(c, id, actor, `captain_${action.action}`, null, { matchId, team: team.name, ...action });
      }
    }
    const matchView = vetoSummary(session);
    return { match: matchView, side, availableMaps: matchView.phase === "ready" || matchView.phase === "ban" ? [...competitiveMaps] : availableVetoMaps(session),
      lobbyCode: !match.complete && ["complete", "playing"].includes(matchView.phase) ? session.lobbyCode ?? null : null,
      rehearsal: settings.rehearsal, finished: match.complete };
  });
}
