import { randomBytes } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import sharp from "sharp";
import { appendTournamentEntrant, changeTournamentIntake } from "@/lib/brackets";
import { valorantEventId } from "@/lib/community-contract";
import { communityEventTransaction, communityRateLimit } from "@/lib/community-events";
import { communityError, communityHash } from "@/lib/community-security";
import { getDbPool } from "@/lib/db";
import { captainVerifierConfigured } from "@/lib/valorant-captain";
import {
  decodeValorantRoster, normalizeTeamIdentity, teamLogoMaxBytes, valorantRosterSummary,
  type ValorantRoster, type ValorantTeamInput, type VerifiedCaptain,
} from "@/lib/valorant-team-contract";
import { ensureValorantTeamIntake } from "@/lib/valorant-team-storage";

type Intake = RowDataPacket & { signup_open: number; bracket_id: string | null };
type SignupIdentity = { voterHash: string; networkHash: string };
type StaffActor = { guildId: string; actorId: string; actorName: string };
const closedEvent = (status: string) => status === "closed" || status === "complete";
const playerKey = (riotId: string) => communityHash(`valorant-team-player:${normalizeTeamIdentity(riotId)}`);

async function seededPlayerKeys(db: Pick<PoolConnection, "execute">, bracketId: string, keys: string[]) {
  if (!keys.length) return new Set<string>();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT player_key FROM valorant_team_players WHERE bracket_id = ? AND player_key IN (${keys.map(() => "?").join(", ")})`,
    [bracketId, ...keys],
  );
  return new Set(rows.map((row) => String(row.player_key)));
}

export async function publicTeamSignupStatus() {
  try {
    await ensureValorantTeamIntake();
    if (!captainVerifierConfigured()) return { available: false, open: false };
    const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT i.signup_open, JSON_UNQUOTE(JSON_EXTRACT(e.settings, '$.status')) AS event_status
      FROM valorant_team_intake i JOIN community_events e ON e.id = i.event_id WHERE i.event_id = ?`, [valorantEventId]);
    if (rows[0]) return { available: true, open: Boolean(rows[0].signup_open) && !closedEvent(rows[0].event_status) };
  } catch { /* The public form stays unavailable until its database is ready. */ }
  return { available: false, open: false };
}

async function intake(c: PoolConnection) {
  const [rows] = await c.execute<Intake[]>("SELECT signup_open, bracket_id FROM valorant_team_intake WHERE event_id = ? FOR UPDATE", [valorantEventId]);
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
  return { reference: String(rows[0].reference_code), ...valorantRosterSummary(decodeValorantRoster(rows[0].roster)) };
}

export async function prepareTeamSignup(input: ValorantTeamInput, payloadHash: string, identity: SignupIdentity) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    const existing = await existingSignup(c, input.requestId, payloadHash, identity.voterHash);
    if (existing) return existing;
    if (!current.signup_open || closedEvent(event.settings.status)) communityError("Team signup is currently closed.");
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
    if (!current.signup_open || closedEvent(event.settings.status)) communityError("Team signup is currently closed.");
    const roster: ValorantRoster = { entryType: input.entryType, players: input.players, substitute: input.substitute };
    const summary = valorantRosterSummary(roster);
    let name = roster.entryType === "solo" ? roster.players[0].riotId : input.teamName;
    const teamKey = communityHash(`valorant-${roster.entryType === "solo" ? "solo-player" : "team-name"}:${normalizeTeamIdentity(name)}`);
    const starterKeys = roster.players.map((player) => playerKey(player.riotId));
    const subKey = roster.substitute ? playerKey(roster.substitute.riotId) : null;
    let keys = subKey ? [...starterKeys, subKey] : starterKeys;
    let previous: RowDataPacket | undefined;
    let previousSeeded = false;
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
        if (previous.payload_hash === payloadHash) return { reference: String(previous.reference_code), ...summary };
        const previousRoster = decodeValorantRoster(previous.roster);
        if (previousRoster.entryType === "team" && roster.entryType === "solo") {
          communityError("This Discord account already has a team signup. Contact the organisers to change it to a solo signup.");
        }
        previousSeeded = valorantRosterSummary(previousRoster).seeded;
        if (previousSeeded) {
          const sameStarters = previousRoster.players.every((player, index) => playerKey(player.riotId) === starterKeys[index]);
          if (previous.team_key !== teamKey || !summary.seeded || !sameStarters
              || Number(previous.captain_index) !== input.captainIndex || !subKey || previousRoster.substitute) {
            communityError("This team is already in the bracket. You can add one substitute with the same team name, starters and captain. Contact the organisers for other changes.");
          }
          name = String(previous.team_name);
          keys = [subKey];
        }
      }
      if ((await seededPlayerKeys(c, current.bracket_id, keys)).size) {
        communityError("A player is already on a confirmed roster. Check the Riot IDs or contact the organisers.");
      }
    }
    const id = await appendTournamentEntrant(c, current.bracket_id, summary.seeded && !previousSeeded ? name : null,
      { guildId: captain.guildId, actorId: captain.id, actorName: "Team signup" });
    if (!current.bracket_id) await c.execute("UPDATE valorant_team_intake SET bracket_id = ? WHERE event_id = ?", [id, valorantEventId]);

    const reference = previous ? String(previous.reference_code) : `XEN-VAL-${randomBytes(6).toString("hex").toUpperCase()}`;
    if (previous) {
      await c.execute(`UPDATE valorant_teams SET request_id = ?, payload_hash = ?, team_name = ?, team_key = ?, roster = ?,
        captain_index = ?, captain_username = ?, logo = COALESCE(?, logo) WHERE bracket_id = ? AND reference_code = ?`,
      [input.requestId, payloadHash, name, teamKey, JSON.stringify(roster), input.captainIndex, captain.username, logo, id, reference]);
    } else {
      await c.execute(`INSERT INTO valorant_teams (bracket_id, reference_code, request_id, submitter_hash, payload_hash, team_name,
        team_key, roster, captain_index, captain_id, captain_username, logo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, reference, input.requestId, identity.voterHash, payloadHash, name, teamKey,
        JSON.stringify(roster), input.captainIndex, captain.id, captain.username, logo]);
    }
    if (summary.seeded) {
      await c.execute(`INSERT INTO valorant_team_players (bracket_id, player_key) VALUES ${keys.map(() => "(?, ?)").join(", ")}`,
        keys.flatMap((key) => [id, key]));
    }
    return { reference, ...summary };
  });
}

export async function listValorantTeams(guildId: string, after: number | null) {
  await ensureValorantTeamIntake();
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT i.signup_open, i.bracket_id, b.guild_id,
      JSON_UNQUOTE(JSON_EXTRACT(e.settings, '$.status')) AS event_status
    FROM valorant_team_intake i JOIN community_events e ON e.id = i.event_id
    LEFT JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ?`, [valorantEventId]);
  const current = rows[0];
  if (!current) communityError("The team signup migration has not been applied.", 409);
  if (current.bracket_id && current.guild_id !== guildId) communityError("Valorant team signup is linked to another Discord server.", 403);
  const db = getDbPool();
  const [teams] = current.bracket_id
    ? await db.execute<RowDataPacket[]>("SELECT id, reference_code, team_name, captain_username, roster, logo IS NOT NULL AS has_logo FROM valorant_teams WHERE bracket_id = ? AND id > ? ORDER BY id LIMIT 26", [current.bracket_id, after ?? 0])
    : [[]];
  const entries = teams.slice(0, 25).map((row) => {
    const roster = decodeValorantRoster(row.roster);
    const summary = valorantRosterSummary(roster);
    const keys = summary.seeded ? [] : roster.players.map((player) => playerKey(player.riotId));
    return { row, summary, keys };
  });
  const placed = await seededPlayerKeys(db, current.bracket_id, Array.from(new Set(entries.flatMap(({ keys }) => keys))));
  return {
    signupOpen: Boolean(current.signup_open),
    eventClosed: closedEvent(current.event_status),
    bracketId: current.bracket_id as string | null,
    teams: entries.map(({ row, summary, keys }) => ({ reference: String(row.reference_code), name: String(row.team_name),
      captain: String(row.captain_username), hasLogo: Boolean(row.has_logo), ...summary, placedCount: keys.filter((key) => placed.has(key)).length })),
    next: teams.length > 25 ? Number(teams[24].id) : null,
  };
}

export async function valorantTeamDetail(guildId: string, reference: string) {
  const db = getDbPool();
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT t.bracket_id, t.reference_code, t.team_name, t.roster, t.captain_index, t.captain_username, t.captain_id, t.logo
    FROM valorant_teams t JOIN event_brackets b ON b.id = t.bracket_id WHERE b.guild_id = ? AND t.reference_code = ?`, [guildId, reference]);
  const row = rows[0];
  if (!row) communityError("Team not found.", 404);
  const roster = decodeValorantRoster(row.roster);
  const summary = valorantRosterSummary(roster);
  const placed = summary.seeded ? new Set<string>() : await seededPlayerKeys(db, row.bracket_id, roster.players.map((player) => playerKey(player.riotId)));
  return { team: {
    reference: String(row.reference_code), name: String(row.team_name), captain: String(row.captain_username), captainId: String(row.captain_id),
    captainIndex: Number(row.captain_index), ...summary, placedCount: placed.size,
    players: roster.players.map((player) => ({ ...player, placed: placed.has(playerKey(player.riotId)) })), substitute: roster.substitute,
    logo: Buffer.isBuffer(row.logo) ? row.logo.toString("base64") : null,
  } };
}

export async function setValorantTeamIntake(actor: StaffActor, open: boolean) {
  await ensureValorantTeamIntake();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const current = await intake(c);
    if (open && closedEvent(event.settings.status)) communityError("Reopen the Valorant event before reopening team signup.");
    if (current.bracket_id) await changeTournamentIntake(c, current.bracket_id, open, actor);
    await c.execute("UPDATE valorant_team_intake SET signup_open = ? WHERE event_id = ?", [open ? 1 : 0, valorantEventId]);
    return { signupOpen: open };
  });
}
