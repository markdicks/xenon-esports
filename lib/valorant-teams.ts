import { randomBytes } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import sharp from "sharp";
import { bracketStateSchema } from "@/lib/bracket-contract";
import { appendTournamentEntrant, changeTournamentIntake, lockTournamentBracket, recordLateSignupReview, recordTournamentPlacement, recordTournamentWithdrawal } from "@/lib/brackets";
import { tournamentCheckInWindow, valorantEventId } from "@/lib/community-contract";
import { communityEventTransaction, communityRateLimit, decodeEventSettings } from "@/lib/community-events";
import { communityError, communityHash } from "@/lib/community-security";
import { getDbPool } from "@/lib/db";
import { captainVerifierConfigured } from "@/lib/valorant-captain";
import {
  decodeValorantRoster, isApprovedValorantEntry, normalizeTeamIdentity, teamLogoMaxBytes, valorantCheckInStatus, valorantRosterSummary, valorantSignupWindow, valorantStarters,
  type StaffValorantTeamInput, type ValorantRoster, type ValorantTeamInput, type ValorantWithdrawalStatus, type VerifiedCaptain,
} from "@/lib/valorant-team-contract";
import { ensureValorantTeamIntake } from "@/lib/valorant-team-storage";
import { readValorantSeeding } from "@/lib/valorant-seeding";

type Intake = RowDataPacket & { signup_open: number; bracket_id: string | null; manually_closed: number | null };
type SignupIdentity = { voterHash: string; networkHash: string };
type StaffActor = { guildId: string; actorId: string; actorName: string };
const closedEvent = (status: string) => status === "closed" || status === "complete";
const playerKey = (riotId: string) => communityHash(`valorant-team-player:${normalizeTeamIdentity(riotId)}`);
const requestStatusSql = "JSON_UNQUOTE(JSON_EXTRACT(roster, '$.lateRequest.status'))";
const manuallyClosedSql = "JSON_UNQUOTE(JSON_EXTRACT(b.state, '$.intakeClosedManually')) = 'true'";
const decodeBracket = (value: unknown) => value ? bracketStateSchema.parse(typeof value === "string" ? JSON.parse(value) : value) : null;

function requireParticipatingTeam(roster: ValorantRoster) {
  if (roster.withdrawal) communityError("An organiser removed this team from the tournament. Contact staff if you need help.");
}

function requireApprovedEntry(roster: ValorantRoster) {
  if (!isApprovedValorantEntry(roster)) communityError("Only approved entries can be added to or removed from tournament rosters.");
}

async function reservedPlayerKeys(db: Pick<PoolConnection, "execute">, bracketId: string, keys: string[]) {
  if (!keys.length) return new Set<string>();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT player_key FROM valorant_team_players WHERE bracket_id = ? AND player_key IN (${keys.map(() => "?").join(", ")})`,
    [bracketId, ...keys],
  );
  return new Set(rows.map((row) => String(row.player_key)));
}

async function reservePlayers(c: PoolConnection, bracketId: string, keys: string[]) {
  if (!keys.length) return;
  await c.execute(`INSERT INTO valorant_team_players (bracket_id, player_key) VALUES ${keys.map(() => "(?, ?)").join(", ")}`,
    keys.flatMap((key) => [bracketId, key]));
}

function carryStaffPlacements(roster: ValorantRoster, previous: ValorantRoster) {
  const staff = previous.players.filter((player) => player.soloReference);
  const players = [...roster.players];
  for (const assigned of staff) {
    const index = players.findIndex((player) => normalizeTeamIdentity(player.riotId) === normalizeTeamIdentity(assigned.riotId));
    if (index === -1) players.push(assigned);
    else players[index] = { ...players[index], soloReference: assigned.soloReference };
  }
  if (players.length > valorantStarters) {
    communityError("Staff already assigned players to your roster. Leave room for them or include their Riot IDs in your starting five.");
  }
  const substitute = roster.substitute;
  if (substitute && players.some((player) => normalizeTeamIdentity(player.riotId) === normalizeTeamIdentity(substitute.riotId))) {
    communityError("A staff-assigned starter cannot also be the substitute.");
  }
  return players;
}

export async function publicTeamSignupStatus() {
  const unavailable = { available: false, open: false, lateRequestOpen: false };
  try {
    await ensureValorantTeamIntake();
    if (!captainVerifierConfigured()) return unavailable;
    const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT i.signup_open, e.settings, ${manuallyClosedSql} AS manually_closed
      FROM valorant_team_intake i JOIN community_events e ON e.id = i.event_id
      LEFT JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ?`, [valorantEventId]);
    if (rows[0]) return { available: true, ...valorantSignupWindow(decodeEventSettings(rows[0].settings), Boolean(rows[0].signup_open), Date.now(), Boolean(rows[0].manually_closed)) };
  } catch { /* The public form stays unavailable until its database is ready. */ }
  return unavailable;
}

async function intake(c: PoolConnection) {
  const [rows] = await c.execute<Intake[]>(`SELECT signup_open, bracket_id, ${manuallyClosedSql} AS manually_closed
    FROM valorant_team_intake i LEFT JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ? FOR UPDATE`, [valorantEventId]);
  if (!rows[0]) communityError("Valorant team signup is temporarily unavailable.", 503);
  return rows[0];
}

export function teamSignupHash(input: ValorantTeamInput) {
  const { entryType, teamName, players, captainIndex, captainDiscord, logo, substitute } = input;
  const payload = [teamName, players, captainIndex, captainDiscord, logo];
  const signed = entryType === "solo" || substitute ? [...payload, entryType, substitute] : payload;
  return communityHash(`valorant-team-payload:${JSON.stringify(signed)}`);
}

async function existingSignup(db: Pick<PoolConnection, "execute">, requestId: string, payloadHash: string, voterHash: string) {
  const [rows] = await db.execute<RowDataPacket[]>("SELECT reference_code, submitter_hash, payload_hash, roster FROM valorant_teams WHERE request_id = ?", [requestId]);
  if (!rows[0]) return null;
  if (rows[0].submitter_hash !== voterHash || rows[0].payload_hash !== payloadHash) {
    communityError("This signup request was already used. Refresh to start another signup.");
  }
  const roster = decodeValorantRoster(rows[0].roster);
  requireParticipatingTeam(roster);
  return { reference: String(rows[0].reference_code), ...valorantRosterSummary(roster) };
}

export async function prepareTeamSignup(input: ValorantTeamInput, payloadHash: string, identity: SignupIdentity) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    const existing = await existingSignup(c, input.requestId, payloadHash, identity.voterHash);
    if (existing) return existing;
    const window = valorantSignupWindow(event.settings, Boolean(current.signup_open), Date.now(), Boolean(current.manually_closed));
    if (!window.open && !window.lateRequestOpen) communityError("The signup window is closed.");
    // Limit repeated Discord lookups without setting an entrant limit.
    await communityRateLimit(c, "valorant-team-verify", identity.networkHash, 120);
    await communityRateLimit(c, "valorant-team-browser", identity.voterHash, 20);
    return null;
  });
}

export async function sanitizeTeamLogo(logo: ValorantTeamInput["logo"]) {
  if (!logo) return null;
  const source = Buffer.from(logo.base64, "base64");
  if (source.length > teamLogoMaxBytes || source.toString("base64") !== logo.base64) {
    communityError("Use a PNG, JPEG or WebP team logo up to 512 KB.", 400);
  }
  try {
    const image = sharp(source, { limitInputPixels: 4096 * 4096, failOn: "warning" });
    const meta = await image.metadata();
    if (`image/${meta.format}` !== logo.type || (meta.pages ?? 1) > 1) throw new Error("Unsupported logo");
    return await image.rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
  } catch {
    communityError("The logo could not be read. Use a static PNG, JPEG or WebP up to 4096 × 4096 pixels.", 400);
  }
}

export async function registerValorantTeam(input: ValorantTeamInput, captain: VerifiedCaptain, logo: Buffer | null, payloadHash: string, identity: SignupIdentity) {
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    const existing = await existingSignup(c, input.requestId, payloadHash, identity.voterHash);
    if (existing) return existing;
    const window = valorantSignupWindow(event.settings, Boolean(current.signup_open), Date.now(), Boolean(current.manually_closed));
    if (!window.open && !window.lateRequestOpen) communityError("The signup window is closed.");
    const roster: ValorantRoster = { entryType: input.entryType, players: input.players, substitute: input.substitute };
    if (window.lateRequestOpen) roster.lateRequest = { status: "pending", requestedAt: new Date().toISOString() };
    let captainIndex = input.captainIndex;
    let name = roster.entryType === "solo" ? roster.players[0].riotId : input.teamName;
    const teamKey = communityHash(`valorant-${roster.entryType === "solo" ? "solo-player" : "team-name"}:${normalizeTeamIdentity(name)}`);
    let previous: RowDataPacket | undefined;
    let previousSeeded = false;
    let reservedHere = new Set<string>();
    if (current.bracket_id) {
      const [teams] = await c.execute<RowDataPacket[]>(
        "SELECT reference_code, team_name, team_key, captain_id, captain_index, submitter_hash, payload_hash, roster FROM valorant_teams WHERE bracket_id = ? AND (team_key = ? OR captain_id = ?)",
        [current.bracket_id, teamKey, captain.id],
      );
      previous = teams.find((team) => team.captain_id === captain.id);
      if (teams.some((team) => team !== previous && team.team_key === teamKey)) {
        communityError(roster.entryType === "solo" ? "This Riot ID already has a solo signup." : "That team name is already registered.");
      }
      if (previous) {
        if (previous.submitter_hash !== identity.voterHash) {
          communityError("This Discord account already has a signup. Use the browser that submitted it or contact the organisers.");
        }
        const previousRoster = decodeValorantRoster(previous.roster);
        requireParticipatingTeam(previousRoster);
        if (previous.payload_hash === payloadHash) return { reference: String(previous.reference_code), ...valorantRosterSummary(previousRoster) };
        if (window.lateRequestOpen && previousRoster.lateRequest?.status !== "pending") {
          communityError("This Discord account already has a signup or reviewed request. Contact the organisers to change its roster.");
        }
        if (previousRoster.assignedTo) communityError("Staff already assigned your solo signup to a team. Contact the organisers to change it.");
        roster.lateRequest = previousRoster.lateRequest ?? roster.lateRequest;
        roster.contactNote = previousRoster.contactNote;
        roster.detailsRevision = previousRoster.detailsRevision;
        roster.staffCreation = previousRoster.staffCreation;
        roster.checkIn = previousRoster.checkIn;
        roster.reminder = previousRoster.reminder;
        if (previousRoster.entryType === "team" && roster.entryType === "solo") {
          communityError("This Discord account already has a team signup. Contact the organisers to change it to a solo signup.");
        }
        previousSeeded = valorantRosterSummary(previousRoster).seeded;
        roster.players = carryStaffPlacements(roster, previousRoster);
        if (roster.staffCreation) {
          const captainReference = String(previous.reference_code);
          captainIndex = roster.players.findIndex((player) => player.soloReference === captainReference);
        }
        if (previousSeeded) {
          const sameStarters = roster.players.length === valorantStarters && previousRoster.players.every((player, index) =>
            normalizeTeamIdentity(player.riotId) === normalizeTeamIdentity(roster.players[index].riotId));
          if (previous.team_key !== teamKey || !sameStarters
              || Number(previous.captain_index) !== captainIndex || !roster.substitute || previousRoster.substitute) {
            communityError("This team is already in the bracket. You can add one substitute with the same team name, starters and captain. Contact the organisers for other changes.");
          }
          name = String(previous.team_name);
        }
        reservedHere = new Set(previousRoster.players.filter((player) => previousSeeded || player.soloReference).map((player) => playerKey(player.riotId)));
      }
    }
    const summary = valorantRosterSummary(roster);
    const keys = [...roster.players, ...(roster.substitute ? [roster.substitute] : [])]
      .map((player) => playerKey(player.riotId)).filter((key) => !reservedHere.has(key));
    if (current.bracket_id && isApprovedValorantEntry(roster) && (await reservedPlayerKeys(c, current.bracket_id, keys)).size) {
      communityError("A player is already assigned or on a confirmed roster. Check the Riot IDs or contact the organisers.");
    }
    const actor = { guildId: captain.guildId, actorId: captain.id, actorName: "Team signup" };
    let id = current.bracket_id;
    if (id && window.lateRequestOpen) await lockTournamentBracket(c, id, captain.guildId);
    else id = await appendTournamentEntrant(c, id, summary.seeded && !previousSeeded ? name : null, actor);
    if (!current.bracket_id) await c.execute("UPDATE valorant_team_intake SET bracket_id = ? WHERE event_id = ?", [id, valorantEventId]);

    const reference = previous ? String(previous.reference_code) : `XEN-VAL-${randomBytes(6).toString("hex").toUpperCase()}`;
    if (previous) {
      await c.execute(`UPDATE valorant_teams SET request_id = ?, payload_hash = ?, team_name = ?, team_key = ?, roster = ?,
        captain_index = ?, captain_username = ?, logo = COALESCE(?, logo) WHERE bracket_id = ? AND reference_code = ?`,
      [input.requestId, payloadHash, name, teamKey, JSON.stringify(roster), captainIndex, captain.username, logo, id, reference]);
    } else {
      await c.execute(`INSERT INTO valorant_teams (bracket_id, reference_code, request_id, submitter_hash, payload_hash, team_name,
        team_key, roster, captain_index, captain_id, captain_username, logo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, reference, input.requestId, identity.voterHash, payloadHash, name, teamKey,
        JSON.stringify(roster), input.captainIndex, captain.id, captain.username, logo]);
    }
    if (summary.seeded) await reservePlayers(c, id, keys);
    return { reference, ...summary };
  });
}

export async function listValorantTeams(guildId: string, after: number | null, awaitingCheckIn = false, pendingRequests = false) {
  await ensureValorantTeamIntake();
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT i.signup_open, i.bracket_id, b.guild_id, e.settings, b.state,
    ${manuallyClosedSql} AS manually_closed, b.published, JSON_LENGTH(JSON_EXTRACT(b.state, '$.scores')) AS score_count
    FROM valorant_team_intake i JOIN community_events e ON e.id = i.event_id
    LEFT JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ?`, [valorantEventId]);
  const current = rows[0];
  if (!current) communityError("The team signup migration has not been applied.", 409);
  if (current.bracket_id && current.guild_id !== guildId) communityError("Valorant team signup is linked to another Discord server.", 403);
  const settings = decodeEventSettings(current.settings);
  const manuallyClosed = Boolean(current.manually_closed);
  const bracket = decodeBracket(current.state);
  const seeding = manuallyClosed && bracket && current.bracket_id ? await readValorantSeeding(String(current.bracket_id), bracket) : null;
  const potential = valorantSignupWindow(settings, true);
  const db = getDbPool();
  const filter = pendingRequests ? `AND ${requestStatusSql} = 'pending'` : awaitingCheckIn ? `AND (
    (JSON_TYPE(roster) = 'ARRAY' AND JSON_LENGTH(roster) = 5)
    OR (JSON_UNQUOTE(JSON_EXTRACT(roster, '$.entryType')) = 'team' AND JSON_LENGTH(JSON_EXTRACT(roster, '$.players')) = 5))
    AND JSON_EXTRACT(roster, '$.withdrawal') IS NULL
    AND COALESCE(${requestStatusSql}, 'approved') = 'approved'
    AND NULLIF(JSON_UNQUOTE(JSON_EXTRACT(roster, '$.checkIn.checkedAt')), 'null') IS NULL` : "";
  const [teams] = current.bracket_id
    ? await db.execute<RowDataPacket[]>(`SELECT id, reference_code, team_name, captain_username, roster, logo IS NOT NULL AS has_logo
      FROM valorant_teams WHERE bracket_id = ? AND id > ? ${filter} ORDER BY id LIMIT 26`, [current.bracket_id, after ?? 0])
    : [[]];
  const entries = teams.slice(0, 25).map((row) => {
    const roster = decodeValorantRoster(row.roster);
    const summary = valorantRosterSummary(roster);
    const keys = summary.seeded || roster.withdrawal ? [] : roster.players.filter((player) => !player.soloReference).map((player) => playerKey(player.riotId));
    return { row, summary, keys, assignedTo: roster.assignedTo, checkedAt: roster.checkIn?.checkedAt ?? null,
      phase: roster.checkIn?.phase ?? null, withdrawalStatus: roster.withdrawal?.status };
  });
  const placed = await reservedPlayerKeys(db, current.bracket_id, Array.from(new Set(entries.flatMap(({ keys }) => keys))));
  return {
    signupOpen: Boolean(current.signup_open),
    lateRequestOpen: valorantSignupWindow(settings, Boolean(current.signup_open), Date.now(), manuallyClosed).lateRequestOpen,
    manuallyClosed, canReopen: !bracket?.tournamentAdmin && !seeding?.finalizedAt
      && (manuallyClosed ? potential.open || potential.lateRequestOpen : !current.signup_open && potential.open),
    tournamentAdmin: Boolean(bracket?.tournamentAdmin), seeding,
    eventClosed: closedEvent(settings.status),
    canCreateTeam: Boolean(current.bracket_id) && !bracket?.tournamentAdmin && !seeding?.finalizedAt && !closedEvent(settings.status) && !Number(current.published) && !Number(current.score_count),
    deadlinePassed: !closedEvent(settings.status) && !valorantSignupWindow(settings, true).open,
    checkInWindow: tournamentCheckInWindow(settings),
    bracketId: current.bracket_id as string | null,
    teams: entries.map(({ row, summary, keys, assignedTo, checkedAt, phase, withdrawalStatus }) => ({ reference: String(row.reference_code), name: String(row.team_name),
      captain: String(row.captain_username), hasLogo: Boolean(row.has_logo), ...summary, assignedTo, checkedAt, phase, withdrawalStatus,
      ...(bracket?.checkInSeeding?.finalizedAt && summary.seeded ? { inFinalBracket: bracket.entrants.includes(String(row.team_name)) } : {}),
      placedCount: keys.filter((key) => placed.has(key)).length })),
    next: teams.length > 25 ? Number(teams[24].id) : null,
  };
}

export async function valorantTeamDetail(guildId: string, reference: string) {
  const db = getDbPool();
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT t.bracket_id, t.reference_code, t.team_name, t.roster, t.captain_index, t.captain_username, t.captain_id, t.logo,
      b.published, b.state, JSON_LENGTH(JSON_EXTRACT(b.state, '$.scores')) AS score_count
    FROM valorant_teams t JOIN event_brackets b ON b.id = t.bracket_id WHERE b.guild_id = ? AND t.reference_code = ?`, [guildId, reference]);
  const row = rows[0];
  if (!row) communityError("Team not found.", 404);
  const roster = decodeValorantRoster(row.roster);
  const summary = valorantRosterSummary(roster);
  const bracket = decodeBracket(row.state);
  const rosterLocked = Boolean(bracket?.tournamentAdmin || bracket?.checkInSeeding?.finalizedAt);
  const placed = summary.seeded || roster.withdrawal ? new Set<string>() : await reservedPlayerKeys(db, row.bracket_id,
    roster.players.filter((player) => !player.soloReference).map((player) => playerKey(player.riotId)));
  return { team: {
    reference: String(row.reference_code), name: String(row.team_name), captain: String(row.captain_username), captainId: String(row.captain_id),
    captainIndex: Number(row.captain_index), ...summary, placedCount: placed.size, assignedTo: roster.assignedTo,
    checkIn: summary.seeded || (roster.withdrawal && roster.checkIn) ? valorantCheckInStatus(roster) : null,
    contactNote: roster.contactNote ?? "", withdrawal: roster.withdrawal, withdrawalStatus: roster.withdrawal?.status,
    ...(bracket?.checkInSeeding?.finalizedAt && summary.seeded ? { inFinalBracket: bracket.entrants.includes(String(row.team_name)) } : {}),
    canWithdraw: !rosterLocked && roster.entryType === "team" && isApprovedValorantEntry(roster) && !roster.withdrawal,
    canAssignSolo: !rosterLocked && roster.entryType === "team" && isApprovedValorantEntry(roster) && !roster.withdrawal && !summary.seeded && !Number(row.published) && !Number(row.score_count),
    canApproveRequest: !rosterLocked && roster.lateRequest?.status === "pending" && !Number(row.published) && !Number(row.score_count),
    players: roster.players.map((player) => ({ ...player, placed: placed.has(playerKey(player.riotId)) })), substitute: roster.substitute,
    logo: Buffer.isBuffer(row.logo) ? row.logo.toString("base64") : null,
  } };
}

export async function reviewValorantLateSignup(actor: StaffActor, reference: string, approved: boolean) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const { bracket_id: id } = await intake(c);
    if (!id) communityError("The Valorant intake has no signups.", 404);
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT t.team_name, t.roster FROM valorant_teams t
      JOIN event_brackets b ON b.id = t.bracket_id WHERE t.bracket_id = ? AND b.guild_id = ? AND b.event_id = ? AND t.reference_code = ?`,
    [id, actor.guildId, valorantEventId, reference]);
    if (!rows[0]) communityError("Late request not found.", 404);
    const roster = decodeValorantRoster(rows[0].roster);
    const status = approved ? "approved" : "declined";
    if (roster.lateRequest?.status === status) return { reference, ...valorantRosterSummary(roster) };
    if (roster.lateRequest?.status !== "pending") communityError("This signup has no pending late request.");
    if (approved && closedEvent(event.settings.status)) communityError("This event is closed.");
    roster.lateRequest = { ...roster.lateRequest, status, reviewedAt: new Date().toISOString(), reviewedBy: actor.actorId };
    const summary = valorantRosterSummary(roster);
    const keys = [...roster.players, ...(roster.substitute ? [roster.substitute] : [])].map((player) => playerKey(player.riotId));
    if (approved && (await reservedPlayerKeys(c, id, keys)).size) {
      communityError("A player on this request is already on another roster. Check the Riot IDs before approving.");
    }
    await recordLateSignupReview(c, id, actor, { reference, approved, seedName: summary.seeded ? String(rows[0].team_name) : null });
    if (summary.seeded) await reservePlayers(c, id, keys);
    await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?", [JSON.stringify(roster), id, reference]);
    return { reference, ...summary };
  });
}

export async function listValorantSoloOptions(guildId: string, teamReference: string | undefined, search: string, after: number | null) {
  await ensureValorantTeamIntake();
  const db = getDbPool();
  const [targets] = await db.execute<RowDataPacket[]>(`SELECT b.id, t.roster FROM valorant_team_intake i
    JOIN event_brackets b ON b.id = i.bracket_id
    LEFT JOIN valorant_teams t ON t.bracket_id = b.id AND t.reference_code = ?
    WHERE i.event_id = ? AND b.guild_id = ? AND b.event_id = ?`, [teamReference ?? null, valorantEventId, guildId, valorantEventId]);
  if (teamReference && !targets[0]?.roster) communityError("Team not found.", 404);
  if (!targets[0]) return { players: [], next: null };
  const target = targets[0].roster ? decodeValorantRoster(targets[0].roster) : null;
  if (target && (target.entryType !== "team" || !isApprovedValorantEntry(target) || target.withdrawal || valorantRosterSummary(target).seeded)) return { players: [], next: null };
  const id = String(targets[0].id);
  const needle = normalizeTeamIdentity(search);
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT id, reference_code, team_name, captain_username, roster
    FROM valorant_teams WHERE bracket_id = ? AND id > ? AND JSON_UNQUOTE(JSON_EXTRACT(roster, '$.entryType')) = 'solo'
    AND JSON_EXTRACT(roster, '$.assignedTo') IS NULL
    AND COALESCE(${requestStatusSql}, 'approved') = 'approved'
    AND (LOCATE(?, LOWER(team_name)) > 0 OR LOCATE(?, LOWER(captain_username)) > 0) ORDER BY id LIMIT 26`,
  [id, after ?? 0, needle, needle]);
  const members = target ? [...target.players, ...(target.substitute ? [target.substitute] : [])] : [];
  const targetKeys = new Set(members.map((player) => playerKey(player.riotId)));
  const page = rows.slice(0, 25).map((row) => ({ row, key: playerKey(decodeValorantRoster(row.roster).players[0].riotId) }));
  const reserved = await reservedPlayerKeys(db, id, page.map(({ key }) => key));
  return {
    players: page.filter(({ key }) => !reserved.has(key) && !targetKeys.has(key)).map(({ row }) => ({
      reference: String(row.reference_code), riotId: String(row.team_name), discord: String(row.captain_username),
    })),
    next: rows.length > 25 ? Number(rows[24].id) : null,
  };
}

export async function createValorantTeamFromSolos(actor: StaffActor, input: StaffValorantTeamInput) {
  await ensureValorantTeamIntake();
  const { teamName, soloReferences, captainReference } = input;
  const nameKey = normalizeTeamIdentity(teamName);
  const teamKey = communityHash(`valorant-team-name:${nameKey}`);
  const stamp = communityHash(`valorant-staff-team:${JSON.stringify([nameKey, captainReference, [...soloReferences].sort()])}`);
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const { bracket_id: id } = await intake(c);
    if (!id) communityError("The Valorant intake has no signups.", 404);
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT t.reference_code, t.roster FROM valorant_teams t
      JOIN event_brackets b ON b.id = t.bracket_id WHERE t.bracket_id = ? AND b.guild_id = ? AND b.event_id = ?
      AND t.reference_code IN (${soloReferences.map(() => "?").join(", ")})`, [id, actor.guildId, valorantEventId, ...soloReferences]);
    if (rows.length !== soloReferences.length) communityError("One or more solo signups were not found in this tournament.", 404);
    const sources = new Map(rows.map((row) => [String(row.reference_code), decodeValorantRoster(row.roster)]));
    const captain = sources.get(captainReference)!;
    requireParticipatingTeam(captain);
    if (captain.staffCreation === stamp) return { reference: captainReference, ...valorantRosterSummary(captain) };
    if (closedEvent(event.settings.status)) communityError("This event is closed. Reopen it before creating teams.");
    const players = soloReferences.map((reference) => {
      const source = sources.get(reference)!;
      requireApprovedEntry(source);
      if (source.entryType !== "solo" || source.assignedTo) communityError("A selected signup is already on a team. Refresh the solo list and choose available players.");
      return { ...source.players[0], soloReference: reference };
    });
    const keys = players.map((player) => playerKey(player.riotId));
    if (new Set(keys).size !== keys.length || (await reservedPlayerKeys(c, id, keys)).size) {
      communityError("A selected Riot ID appears twice or is already on a team. Refresh the solo list and choose available players.");
    }
    const [duplicates] = await c.execute<RowDataPacket[]>(
      "SELECT reference_code FROM valorant_teams WHERE bracket_id = ? AND team_key = ?", [id, teamKey]);
    if (duplicates.length) communityError("That team name is already registered.");

    // Promote the captain's signup in place so their Discord identity, browser claim and reference still work.
    const team: ValorantRoster = { ...captain, entryType: "team", players, staffCreation: stamp };
    const summary = valorantRosterSummary(team);
    await recordTournamentPlacement(c, id, actor, { teamReference: captainReference, soloReferences, seedName: summary.seeded ? teamName : null });
    await reservePlayers(c, id, keys);
    await c.execute("UPDATE valorant_teams SET team_name = ?, team_key = ?, roster = ?, captain_index = ? WHERE bracket_id = ? AND reference_code = ?",
      [teamName, teamKey, JSON.stringify(team), soloReferences.indexOf(captainReference), id, captainReference]);
    for (const reference of soloReferences) {
      if (reference === captainReference) continue;
      const roster = { ...sources.get(reference)!, assignedTo: captainReference };
      await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?",
        [JSON.stringify(roster), id, reference]);
    }
    return { reference: captainReference, ...summary };
  });
}

export async function assignValorantSolo(actor: StaffActor, teamReference: string, soloReference: string) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    if (!current.bracket_id) communityError("The Valorant intake has no signups.", 404);
    const id = current.bracket_id;
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT t.reference_code, t.team_name, t.roster FROM valorant_teams t
      JOIN event_brackets b ON b.id = t.bracket_id WHERE t.bracket_id = ? AND b.guild_id = ? AND t.reference_code IN (?, ?)`,
    [id, actor.guildId, teamReference, soloReference]);
    const team = rows.find((row) => row.reference_code === teamReference);
    const solo = rows.find((row) => row.reference_code === soloReference);
    if (!team || !solo) communityError("Couldn't find both signups in this tournament.", 404);
    const target = decodeValorantRoster(team.roster);
    const source = decodeValorantRoster(solo.roster);
    if (target.entryType !== "team" || source.entryType !== "solo") communityError("Choose a solo signup and an incomplete team.");
    requireParticipatingTeam(target);
    requireApprovedEntry(target);
    requireApprovedEntry(source);
    if (source.assignedTo === teamReference && target.players.some((player) => player.soloReference === soloReference)) {
      return { reference: teamReference, ...valorantRosterSummary(target) };
    }
    if (closedEvent(event.settings.status)) communityError("This event is closed. Reopen it before assigning players.");
    if (source.assignedTo) communityError("This solo player has already been assigned to a team.");
    if (valorantRosterSummary(target).seeded) communityError("This team already has five starters.");

    const player = { ...source.players[0], soloReference };
    const key = playerKey(player.riotId);
    const unreserved = [...target.players, ...(target.substitute ? [target.substitute] : [])].filter((member) => !member.soloReference);
    if ([...target.players, ...(target.substitute ? [target.substitute] : [])].some((member) => playerKey(member.riotId) === key)) {
      communityError("This player is already listed on the team.");
    }
    target.players.push(player);
    const summary = valorantRosterSummary(target);
    const keys = summary.seeded ? [key, ...unreserved.map((member) => playerKey(member.riotId))] : [key];
    const conflicts = await reservedPlayerKeys(c, id, keys);
    if (conflicts.has(key)) communityError("This solo player is already on another roster.");
    if (conflicts.size) communityError("A player on this team is already on another roster. Update the team before filling its last slot.");

    await recordTournamentPlacement(c, id, actor, { teamReference, soloReference, seedName: summary.seeded ? String(team.team_name) : null });
    await reservePlayers(c, id, keys);
    await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?",
      [JSON.stringify(target), id, teamReference]);
    source.assignedTo = teamReference;
    await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?",
      [JSON.stringify(source), id, soloReference]);
    return { reference: teamReference, ...summary };
  });
}

export async function withdrawValorantTeam(actor: StaffActor, reference: string, status: ValorantWithdrawalStatus, reason: string) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c) => {
    const { bracket_id: id } = await intake(c);
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT t.team_name, t.roster FROM valorant_teams t
      JOIN event_brackets b ON b.id = t.bracket_id WHERE t.bracket_id = ? AND b.guild_id = ? AND b.event_id = ? AND t.reference_code = ?`,
    [id, actor.guildId, valorantEventId, reference]);
    if (!id || !rows[0]) communityError("Team not found in this tournament.", 404);
    const roster = decodeValorantRoster(rows[0].roster);
    if (roster.entryType !== "team") communityError("Only team signups can be withdrawn.");
    requireApprovedEntry(roster);
    if (roster.withdrawal) return { reference, withdrawal: roster.withdrawal };

    const { seeded } = valorantRosterSummary(roster);
    await recordTournamentWithdrawal(c, id, actor, { reference, name: String(rows[0].team_name), seeded, status, reason });
    const players = seeded ? [...roster.players, ...(roster.substitute ? [roster.substitute] : [])]
      : roster.players.filter((player) => player.soloReference);
    const keys = players.map((player) => playerKey(player.riotId));
    if (keys.length) await c.execute(`DELETE FROM valorant_team_players WHERE bracket_id = ? AND player_key IN (${keys.map(() => "?").join(", ")})`, [id, ...keys]);

    const soloReferences = roster.players.flatMap((player) => player.soloReference && player.soloReference !== reference ? [player.soloReference] : []);
    if (soloReferences.length) {
      const [solos] = await c.execute<RowDataPacket[]>(`SELECT reference_code, roster FROM valorant_teams
        WHERE bracket_id = ? AND reference_code IN (${soloReferences.map(() => "?").join(", ")})`, [id, ...soloReferences]);
      for (const row of solos) {
        const solo = decodeValorantRoster(row.roster);
        if (solo.entryType !== "solo" || solo.assignedTo !== reference) continue;
        delete solo.assignedTo;
        await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?", [JSON.stringify(solo), id, row.reference_code]);
      }
    }
    roster.withdrawal = { status, reason, at: new Date().toISOString() };
    await c.execute("UPDATE valorant_teams SET roster = ? WHERE bracket_id = ? AND reference_code = ?", [JSON.stringify(roster), id, reference]);
    return { reference, withdrawal: roster.withdrawal };
  });
}

export async function setValorantTeamIntake(actor: StaffActor, open: boolean) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    if (open && closedEvent(event.settings.status)) communityError("Reopen the Valorant event before reopening team signup.");
    const potential = valorantSignupWindow(event.settings, true);
    if (open && !potential.open && !potential.lateRequestOpen) communityError("The public signup deadline has passed.");
    let bracketId = current.bracket_id;
    if (!open && !bracketId) {
      bracketId = await appendTournamentEntrant(c, null, null, actor);
      await c.execute("UPDATE valorant_team_intake SET bracket_id = ? WHERE event_id = ?", [bracketId, valorantEventId]);
    }
    if (bracketId && (open || !current.manually_closed)) await changeTournamentIntake(c, bracketId, open, actor);
    await c.execute("UPDATE valorant_team_intake SET signup_open = ? WHERE event_id = ?", [open ? 1 : 0, valorantEventId]);
    return { signupOpen: open };
  });
}
