import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { auditBracket, lockTournamentBracket } from "@/lib/brackets";
import { bracketStateSchema, type BracketState } from "@/lib/bracket-contract";
import { tournamentCheckInWindow, valorantEventId, type EventSettings } from "@/lib/community-contract";
import { communityEventTransaction } from "@/lib/community-events";
import { communityError } from "@/lib/community-security";
import { getDbPool } from "@/lib/db";
import { decodeValorantRoster, valorantRosterSummary } from "@/lib/valorant-team-contract";
import { ensureValorantTeamIntake } from "@/lib/valorant-team-storage";
import { tournamentSettings } from "@/lib/tournament-storage";

type Actor = { guildId: string; actorId: string; actorName: string; owner?: boolean };
type SeedCandidate = { name: string; checked: boolean };
const hasResults = (state: BracketState) => Object.keys(state.scores).length || Object.keys(state.walkovers ?? {}).length;

async function candidates(db: Pick<PoolConnection, "execute">, id: string): Promise<SeedCandidate[]> {
  const [rows] = await db.execute<RowDataPacket[]>("SELECT team_name, roster FROM valorant_teams WHERE bracket_id = ? ORDER BY id", [id]);
  return rows.flatMap((row) => {
    const roster = decodeValorantRoster(row.roster);
    return valorantRosterSummary(roster).seeded ? [{ name: String(row.team_name), checked: Boolean(roster.checkIn?.checkedAt) }] : [];
  });
}

export function attendanceSeeds(state: BracketState, teams: SeedCandidate[]) {
  const eligible = new Map(teams.map((team) => [team.name, team.checked]));
  const order = Array.from(new Set([...(state.checkInSeeding?.seedOrder ?? []), ...state.entrants, ...Array.from(eligible.keys())]))
    .filter((name) => eligible.has(name));
  return { order, checked: order.filter((name) => eligible.get(name)) };
}

export async function readValorantSeeding(id: string, state: BracketState) {
  const { order, checked } = attendanceSeeds(state, await candidates(getDbPool(), id));
  return { generated: Boolean(state.checkInSeeding), finalizedAt: state.checkInSeeding?.finalizedAt ?? null,
    locked: Boolean(state.checkInSeeding?.locked), eligibleCount: order.length, checkedCount: checked.length };
}

async function writeSeeds(c: PoolConnection, id: string, actor: Actor, previous: BracketState,
  seeds: ReturnType<typeof attendanceSeeds>, finalize: boolean) {
  const state = bracketStateSchema.parse({ ...previous, acceptingTeams: false, withdrawnSeeds: undefined,
    entrants: finalize ? seeds.checked : seeds.order, checkInSeeding: { seedOrder: seeds.order,
      ...(finalize ? { finalizedAt: previous.checkInSeeding?.finalizedAt ?? new Date().toISOString() } : {}) } });
  await c.execute("UPDATE event_brackets SET state = ?, revision = ?, updated_by_discord_id = ?, updated_by_name = ? WHERE id = ?",
  [JSON.stringify(state), randomUUID(), actor.actorId, actor.actorName, id]);
  await auditBracket(c, id, actor, finalize ? previous.checkInSeeding?.finalizedAt ? "checkin_seeds_corrected" : "checkin_seeds_finalised" : "checkin_bracket_generated",
    { entrants: previous.entrants }, { entrants: state.entrants, ...(finalize ? { excluded: seeds.order.filter((name) => !seeds.checked.includes(name)) } : {}) });
  return Boolean(state.checkInSeeding?.finalizedAt);
}

function checkInDue(settings: EventSettings) {
  const window = tournamentCheckInWindow(settings);
  return !["closed", "complete"].includes(settings.status) && Boolean(window.opensAt && window.closesAt && Date.now() >= Date.parse(window.closesAt));
}

export async function manageValorantSeeding(actor: Actor, mode: "generate" | "finalize" | "due") {
  await ensureValorantTeamIntake();
  if (mode === "due") {
    const [ready] = await getDbPool().execute<RowDataPacket[]>(`SELECT b.id, JSON_EXTRACT(b.state, '$.checkInSeeding.finalizedAt') IS NOT NULL AS finalized FROM valorant_team_intake i
      JOIN event_brackets b ON b.id = i.bracket_id WHERE i.event_id = ? AND b.guild_id = ?
      AND JSON_EXTRACT(b.state, '$.checkInSeeding') IS NOT NULL`, [valorantEventId, actor.guildId]);
    if (!ready[0]) return { finalized: false };
    if (ready[0].finalized) return { finalized: true };
  }
  return communityEventTransaction(valorantEventId, async (c, event) => {
    if (mode === "due" && !checkInDue(event.settings)) return { finalized: false };
    const [rows] = await c.execute<RowDataPacket[]>("SELECT bracket_id FROM valorant_team_intake WHERE event_id = ? FOR UPDATE", [valorantEventId]);
    const id = rows[0]?.bracket_id as string | undefined;
    if (!id) communityError("Close signups and register at least two complete teams before generating the bracket.");
    const { state } = await lockTournamentBracket(c, id, actor.guildId);
    if (mode === "due" && (!state.checkInSeeding || state.checkInSeeding.finalizedAt || state.checkInSeeding.locked || hasResults(state))) return { finalized: false };
    if (mode !== "due" && state.tournamentAdmin && !actor.owner) communityError("Only the server owner can run this action for a Tournament Admin bracket.", 403);
    if (state.checkInSeeding?.finalizedAt) return { finalized: true };
    if (state.acceptingTeams || !state.intakeClosedManually) communityError("Close public signups and late requests before generating the bracket.");
    if (hasResults(state)) communityError("Check-in seeding is only available before match results are recorded.");
    if (mode === "generate" && state.checkInSeeding && !checkInDue(event.settings)) return { finalized: false };
    if (mode === "finalize" && !state.checkInSeeding) communityError("Generate the provisional bracket first.");
    if (mode === "generate" && state.tournamentAdmin && !state.checkInSeeding) {
      const [admin] = await c.execute<RowDataPacket[]>("SELECT settings FROM event_tournament_admin WHERE bracket_id = ?", [id]);
      if (admin[0] && Object.values(tournamentSettings(admin[0].settings).matches).some((match) => !match.canceled)) {
        communityError("Cancel the existing captain links before generating a check-in bracket.");
      }
    }
    const seeds = attendanceSeeds(state, await candidates(c, id));
    if (seeds.order.length < 2) communityError("At least two approved teams with five starters are needed to generate the bracket.");
    if ((mode === "finalize" || mode === "due") && seeds.checked.length < 2) {
      if (mode === "due") return { finalized: false };
      communityError("At least two teams must check in before you can finalise the bracket.");
    }
    const finalize = mode !== "generate" || (checkInDue(event.settings) && seeds.checked.length >= 2);
    if (mode === "generate" && state.checkInSeeding && !finalize) return { finalized: false };
    return { finalized: await writeSeeds(c, id, actor, state, seeds, finalize) };
  });
}

// Called in the same event transaction as the roster update. A match start and a reseed share the bracket row lock.
export async function reseedAfterCheckIn(c: PoolConnection, id: string, actor: Actor, settings: EventSettings) {
  const { state } = await lockTournamentBracket(c, id, actor.guildId);
  if (!state.checkInSeeding) return;
  if (state.checkInSeeding.locked || hasResults(state)) communityError("Match play has locked these seeds. Contact an organiser to handle a late roster change.");
  if (!state.checkInSeeding.finalizedAt && !checkInDue(settings)) return;
  const seeds = attendanceSeeds(state, await candidates(c, id));
  if (seeds.checked.length < 2) {
    if (state.checkInSeeding.finalizedAt) communityError("Keep at least two checked-in teams in the final bracket.");
    return;
  }
  if (state.checkInSeeding.finalizedAt && JSON.stringify(state.entrants) === JSON.stringify(seeds.checked)) return;
  await writeSeeds(c, id, actor, state, seeds, true);
}
