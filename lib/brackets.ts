import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getDbPool } from "@/lib/db";
import { applyBracketScore, bracketConfigSchema, bracketStateSchema, convertToDoubleElimination, lockCheckInSeeds, resolveBracket, withdrawBracketSeed, type BracketConfig, type BracketState, type SeriesScore, type tournamentSetupSchema } from "@/lib/bracket-contract";
import { eventIdSchema, valorantEventId, type EventId } from "@/lib/community-contract";
import type { z } from "zod";
import { publicTournamentBroadcast } from "@/lib/tournament-storage";
import type { TournamentBroadcast } from "@/lib/tournament-veto";

export const bracketTables = [
  `CREATE TABLE IF NOT EXISTS event_brackets (id CHAR(24) PRIMARY KEY, guild_id VARCHAR(20) NOT NULL, event_id VARCHAR(64) NOT NULL,
    request_id CHAR(36) NOT NULL, revision CHAR(36) NOT NULL, state JSON NOT NULL, published TINYINT(1) NOT NULL DEFAULT 0,
    updated_by_discord_id VARCHAR(20) NOT NULL, updated_by_name VARCHAR(120) NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY bracket_request (guild_id, request_id), KEY bracket_guild (guild_id, created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS event_bracket_audit (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, bracket_id CHAR(24) NOT NULL,
    actor_id VARCHAR(20) NOT NULL, actor_name VARCHAR(120) NOT NULL, operation VARCHAR(40) NOT NULL, old_state JSON NULL, new_state JSON NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), KEY bracket_history (bracket_id, id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];
const decode = (value: unknown) => typeof value === "string" ? JSON.parse(value) : value;
function fail(message: string, status = 409): never { throw Object.assign(Error(message), { status }); }
let initialization: Promise<void> | undefined;
async function ensureTables() {
  initialization ??= (async () => {
    for (const index of [0, 1]) {
      const name = ["event_brackets", "event_bracket_audit"][index];
      try { await getDbPool().execute(`SELECT id FROM ${name} LIMIT 0`); }
      catch (error) { if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") throw error; await getDbPool().execute(bracketTables[index]); }
    }
  })().catch((error) => { initialization = undefined; throw error; });
  await initialization;
}
export { ensureTables as ensureBracketTables };
function project(row: RowDataPacket) {
  const state = bracketStateSchema.parse(decode(row.state));
  return { id: String(row.id), eventId: eventIdSchema.parse(row.event_id), revision: String(row.revision), state,
    enabled: Number(row.published) === 1, unlisted: true as const, updatedAt: new Date(row.updated_at).toISOString(), ...resolveBracket(state) };
}
export type PublicBracket = ReturnType<typeof project> & { broadcast?: TournamentBroadcast; checkInPending?: boolean };
export async function publicBracket(id: string): Promise<PublicBracket | null> {
  try {
    const [rows] = await getDbPool().execute<RowDataPacket[]>("SELECT id, event_id, revision, state, published, updated_at FROM event_brackets WHERE id = ? AND published = 1 LIMIT 1", [id]);
    if (!rows[0]) return null;
    const bracket: PublicBracket = project(rows[0]);
    if (bracket.state.checkInSeeding && !bracket.state.checkInSeeding.finalizedAt) bracket.checkInPending = true;
    delete bracket.state.intakeClosedManually;
    delete bracket.state.checkInSeeding;
    if (!bracket.state.tournamentAdmin) return bracket;
    const broadcast = await publicTournamentBroadcast(id, bracket.matches, bracket.state);
    // Defaults can change with the event schedule even when the bracket row revision stays the same.
    const revision = broadcast?.matchStarts
      ? `${bracket.revision}.${createHash("sha256").update(JSON.stringify(broadcast.matchStarts)).digest("base64url")}`
      : bracket.revision;
    return { ...bracket, revision, broadcast };
  } catch (error) { if ((error as { code?: string }).code === "ER_NO_SUCH_TABLE") return null; throw error; }
}
export async function publicValorantBracketId(): Promise<string | null> {
  try {
    const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT b.id FROM valorant_team_intake i
      JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ? AND b.event_id = ?
      AND b.published = 1 AND JSON_UNQUOTE(JSON_EXTRACT(b.state, '$.listOnEventPage')) = 'true'`, [valorantEventId, valorantEventId]);
    return rows[0]?.id ?? null;
  } catch { return null; }
}
export async function listBrackets(guildId: string) {
  await ensureTables();
  const [rows] = await getDbPool().execute<RowDataPacket[]>("SELECT id, event_id, revision, state, published, updated_at FROM event_brackets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100", [guildId]);
  return { brackets: rows.filter((row) => !decode(row.state).tournamentAdmin).map((row) => {
    const value = project(row);
    const withdrawn = new Set(value.state.withdrawnSeeds);
    const entrants = value.state.acceptingTeams === undefined ? value.state.entrants
      : value.state.entrants.filter((name, index) => Boolean(name) && !withdrawn.has(index + 1));
    return { id: value.id, eventId: value.eventId, name: value.state.name, format: value.state.format, entrants: entrants.length, enabled: value.enabled, revision: value.revision, updatedAt: value.updatedAt, champion: value.champion };
  }) };
}
export async function bracketDetail(guildId: string, id: string) {
  await ensureTables();
  const [rows] = await getDbPool().execute<RowDataPacket[]>("SELECT id, event_id, revision, state, published, updated_at FROM event_brackets WHERE guild_id = ? AND id = ? LIMIT 1", [guildId, id]);
  if (!rows[0]) fail("Bracket not found.", 404);
  if (decode(rows[0].state).tournamentAdmin) fail("Bracket not found.", 404);
  const [history] = await getDbPool().execute<RowDataPacket[]>("SELECT actor_id, actor_name, operation, created_at FROM event_bracket_audit WHERE bracket_id = ? ORDER BY id DESC LIMIT 12", [id]);
  return { bracket: project(rows[0]), history: history.map((row) => ({ actorId: String(row.actor_id), actorName: String(row.actor_name), operation: String(row.operation), at: new Date(row.created_at).toISOString() })) };
}
type Actor = { guildId: string; actorId: string; actorName: string };
export async function auditBracket(c: PoolConnection, id: string, actor: Actor, operation: string, before: unknown, after: unknown) {
  await c.execute("INSERT INTO event_bracket_audit (bracket_id, actor_id, actor_name, operation, old_state, new_state) VALUES (?, ?, ?, ?, ?, ?)", [id, actor.actorId, actor.actorName, operation, before ? JSON.stringify(before) : null, JSON.stringify(after)]);
}
const audit = auditBracket;
export function auditTournamentTeam(c: PoolConnection, id: string, actor: Actor,
  operation: "team_checkin" | "checkin_reminder", reference: string, before: unknown, after: unknown) {
  return audit(c, id, actor, operation, before, { reference, record: after });
}

export async function lockTournamentBracket(c: PoolConnection, id: string, guildId: string) {
  const [rows] = await c.execute<RowDataPacket[]>(
    "SELECT state, published FROM event_brackets WHERE id = ? AND guild_id = ? AND event_id = ? FOR UPDATE", [id, guildId, valorantEventId]);
  if (!rows[0]) fail("The Valorant team bracket is unavailable.", 503);
  const state = bracketStateSchema.parse(decode(rows[0].state));
  if (state.acceptingTeams === undefined) fail("This bracket is not linked to team signup.", 503);
  return { state, published: Boolean(Number(rows[0].published)) };
}

async function seedTournamentTeam(c: PoolConnection, id: string, state: BracketState, teamName: string, actor: Actor) {
  const entrants = [...state.entrants.filter(Boolean), teamName];
  if (entrants.length === 1) entrants.push("");
  await c.execute("UPDATE event_brackets SET state = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE id = ?",
    [JSON.stringify({ ...state, entrants }), randomUUID(), actor.actorId, actor.actorName, id]);
  await audit(c, id, actor, "team_registered", null, { teamName });
}

export async function appendTournamentEntrant(c: PoolConnection, currentId: string | null, teamName: string | null, actor: Actor) {
  if (!currentId) {
    const id = randomBytes(12).toString("hex");
    const state: BracketState = { name: "Xenon x PPP Valorant 5v5", format: "single", entrants: [teamName || "", ""],
      roundBestOf: 1, finalBestOf: 3, scores: {}, acceptingTeams: true };
    await c.execute("INSERT INTO event_brackets (id, guild_id, event_id, request_id, revision, state, published, updated_by_discord_id, updated_by_name) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
      [id, actor.guildId, valorantEventId, randomUUID(), randomUUID(), JSON.stringify(state), actor.actorId, actor.actorName]);
    await audit(c, id, actor, "teams_bracket_created", null, { enabled: false });
    return id;
  }
  const { state, published } = await lockTournamentBracket(c, currentId, actor.guildId);
  if (!state.acceptingTeams || published) fail("Team registration is currently closed.");
  if (teamName) await seedTournamentTeam(c, currentId, state, teamName, actor);
  return currentId;
}

export async function recordTournamentPlacement(c: PoolConnection, id: string, actor: Actor,
  placement: { teamReference: string; seedName: string | null } & ({ soloReference: string } | { soloReferences: string[] })) {
  const { seedName, ...detail } = placement;
  const { state, published } = await lockTournamentBracket(c, id, actor.guildId);
  if (state.checkInSeeding?.finalizedAt) fail("The check-in seeds have already been finalised.");
  if (state.tournamentAdmin) fail("Use Tournament Admin to add teams after tournament setup.");
  if (published || Object.keys(state.scores).length) fail("Solo placements are locked once the bracket is shared or scores are recorded.");
  if (seedName) await seedTournamentTeam(c, id, state, seedName, actor);
  await audit(c, id, actor, "soloReferences" in placement ? "team_created_from_solos" : "solo_player_assigned", null, detail);
}

export async function recordLateSignupReview(c: PoolConnection, id: string, actor: Actor,
  request: { reference: string; approved: boolean; seedName: string | null }) {
  const { state, published } = await lockTournamentBracket(c, id, actor.guildId);
  if (state.checkInSeeding?.finalizedAt && request.approved) fail("The check-in seeds have already been finalised.");
  if (state.tournamentAdmin && request.approved) fail("Late entries must be approved before Tournament Admin takes over the bracket.");
  if (request.approved && (published || Object.keys(state.scores).length)) {
    fail("Late requests can only be approved before the bracket is shared or scores are recorded.");
  }
  if (request.seedName) await seedTournamentTeam(c, id, state, request.seedName, actor);
  await audit(c, id, actor, request.approved ? "late_request_approved" : "late_request_declined", null, { reference: request.reference });
}

export async function recordTournamentWithdrawal(c: PoolConnection, id: string, actor: Actor,
  team: { reference: string; name: string; seeded: boolean; status: string; reason: string }) {
  const { state } = await lockTournamentBracket(c, id, actor.guildId);
  if (state.tournamentAdmin) fail("Entrants are locked into the Tournament Admin bracket.");
  if (state.checkInSeeding?.finalizedAt) fail("Use a check-in correction before play, or record a walkover after play starts.");
  const seed = state.entrants.indexOf(team.name) + 1;
  if (team.seeded !== Boolean(seed)) fail("The roster and bracket disagree. Reload the team before removing it.");
  if (!seed) {
    await audit(c, id, actor, "team_withdrawn", null, team);
    return;
  }
  const result = withdrawBracketSeed(state, seed);
  await c.execute("UPDATE event_brackets SET state = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE id = ?",
    [JSON.stringify(result.state), randomUUID(), actor.actorId, actor.actorName, id]);
  await audit(c, id, actor, "team_withdrawn", { seed, scores: state.scores }, { ...team, seed, cleared: result.cleared });
}

export async function changeTournamentIntake(c: PoolConnection, id: string, open: boolean, actor: Actor) {
  const { state, published } = await lockTournamentBracket(c, id, actor.guildId);
  if (state.tournamentAdmin && open) fail("Tournament Admin is managing the entrants for this bracket.");
  if (open && state.checkInSeeding?.finalizedAt) fail("The check-in seeds have already been finalised.");
  if (open && (Object.keys(state.scores).length || published)) {
    fail("Disable the viewing link and clear recorded results before reopening team signup.");
  }
  await c.execute("UPDATE event_brackets SET state = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE id = ?",
    [JSON.stringify({ ...state, acceptingTeams: open, intakeClosedManually: !open, ...(open ? { checkInSeeding: undefined } : {}) }), randomUUID(), actor.actorId, actor.actorName, id]);
  await audit(c, id, actor, "team_intake_changed", { open: state.acceptingTeams }, { open });
}
export async function createBracket(input: Actor & { eventId: EventId; requestId: string; config: BracketConfig }) {
  await ensureTables(); const config = bracketConfigSchema.parse(input.config), c = await getDbPool().getConnection();
  let id = randomBytes(12).toString("hex");
  try {
    await c.beginTransaction();
    const state = bracketStateSchema.parse({ ...config, scores: {} });
    // The unique request key serialises duplicate submissions without a missing-row gap lock.
    await c.execute("INSERT INTO event_brackets (id, guild_id, event_id, request_id, revision, state, published, updated_by_discord_id, updated_by_name) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
      [id, input.guildId, input.eventId, input.requestId, randomUUID(), JSON.stringify(state), input.actorId, input.actorName]);
    await audit(c, id, input, "created", null, { state, enabled: false }); await c.commit();
  } catch (error) {
    await c.rollback();
    if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
    const [rows] = await getDbPool().execute<RowDataPacket[]>("SELECT id FROM event_brackets WHERE guild_id = ? AND request_id = ?", [input.guildId, input.requestId]);
    if (!rows[0]) throw error; id = String(rows[0].id);
  } finally { c.release(); }
  return bracketDetail(input.guildId, id);
}
type Change = Actor & { id: string; revision: string } & (
  { action: "configure"; config: BracketConfig; confirmReset: boolean } | { action: "score"; matchId: string; score: SeriesScore; confirmReset: boolean }
  | { action: "tournament-configure"; config: z.infer<typeof tournamentSetupSchema>; confirmReset: boolean }
  | { action: "sharing"; enabled: boolean; listOnEventPage?: boolean } | { action: "reset"; confirmed: true });
export async function changeBracket(input: Change) {
  await ensureTables(); const c = await getDbPool().getConnection();
  try {
    await c.beginTransaction();
    const [rows] = await c.execute<RowDataPacket[]>("SELECT id, event_id, revision, state, published, updated_at FROM event_brackets WHERE guild_id = ? AND id = ? FOR UPDATE", [input.guildId, input.id]);
    if (!rows[0]) fail("Bracket not found.", 404);
    const before = project(rows[0]);
    if (before.state.tournamentAdmin) fail("Bracket not found.", 404);
    if (before.revision !== input.revision) fail("This bracket changed in another editor. Reload it before saving.");
    let state: BracketState = before.state, enabled = before.enabled;
    const managed = state.acceptingTeams !== undefined;
    if (state.acceptingTeams && (input.action === "score" || input.action === "reset" || (input.action === "sharing" && input.enabled))) {
      fail("Close team signup before recording scores or enabling the viewing link.");
    }
    if (input.action === "configure" || input.action === "tournament-configure") {
      if (managed !== (input.action === "tournament-configure")) fail("Use the bracket's own setup controls.");
      const config = input.action === "tournament-configure" ? { ...input.config, entrants: state.entrants } : bracketConfigSchema.parse(input.config);
      const series = (value: BracketConfig) => JSON.stringify([value.entrants, value.roundBestOf, value.finalBestOf]);
      const seriesChanged = series(state) !== series(config);
      if (!seriesChanged && state.format === "single" && config.format === "double") {
        state = convertToDoubleElimination({ ...state, name: config.name });
      } else if (seriesChanged || state.format !== config.format) {
        if (Object.keys(state.scores).length && !input.confirmReset) fail("Changing entrants, structure or series lengths clears recorded results. Confirm the reset before saving.");
        state = bracketStateSchema.parse({ ...state, ...config, scores: {} });
      } else state = { ...state, name: config.name };
    } else if (input.action === "score") {
      lockCheckInSeeds(state);
      const result = applyBracketScore(state, input.matchId, input.score);
      if (result.cleared.length && !input.confirmReset) fail(`This correction clears ${result.cleared.length} affected later result(s). Confirm the reset before saving.`);
      state = result.state;
    } else if (input.action === "sharing") {
      if (input.listOnEventPage && (!managed || before.eventId !== valorantEventId || !input.enabled)) {
        fail("Only the published Valorant team bracket can appear on the event page.");
      }
      enabled = input.enabled;
      if (input.listOnEventPage !== undefined || (!enabled && state.listOnEventPage)) {
        state = { ...state, listOnEventPage: enabled && Boolean(input.listOnEventPage) };
      }
    } else state = { ...state, scores: {} };
    await c.execute("UPDATE event_brackets SET state = ?, published = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE guild_id = ? AND id = ?",
      [JSON.stringify(state), enabled ? 1 : 0, randomUUID(), input.actorId, input.actorName, input.guildId, input.id]);
    await audit(c, input.id, input, input.action, { state: before.state, enabled: before.enabled }, { state, enabled });
    await c.commit();
  } catch (error) { await c.rollback(); throw error; } finally { c.release(); }
  return bracketDetail(input.guildId, input.id);
}
