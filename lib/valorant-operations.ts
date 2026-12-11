import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { auditTournamentTeam } from "@/lib/brackets";
import { tournamentCheckInWindow, valorantEventId, type EventSettings } from "@/lib/community-contract";
import { communityEventTransaction } from "@/lib/community-events";
import { communityError, communityHash } from "@/lib/community-security";
import { ensureValorantTeamIntake } from "@/lib/valorant-team-storage";
import { sanitizeTeamLogo } from "@/lib/valorant-teams";
import { reseedAfterCheckIn } from "@/lib/valorant-seeding";
import {
  decodeValorantRoster, isApprovedValorantEntry, normalizeTeamIdentity, teamPlayerSchema, valorantCheckInStatus, valorantRosterSummary,
  type ValorantRoster, type ValorantTeamInput,
} from "@/lib/valorant-team-contract";

type StaffActor = { guildId: string; actorId: string; actorName: string };
type Entry = RowDataPacket & {
  bracket_id: string; guild_id: string; reference_code: string; team_name: string; captain_id: string;
  captain_username: string; submitter_hash: string; has_logo: number; uses_checkin_seeds?: number;
};
type EntryScope = { reference: string; guildId?: string } | { captainId: string; guildId: string };
type EntryContext = { c: PoolConnection; entry: Entry; roster: ValorantRoster; settings: EventSettings };

async function withEntry<T>(scope: EntryScope, operation: (entry: EntryContext) => Promise<T> | T) {
  await ensureValorantTeamIntake();
  const byReference = "reference" in scope;
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const [rows] = await c.execute<Entry[]>(`SELECT t.bracket_id, b.guild_id, t.reference_code, t.team_name,
        t.captain_id, t.captain_username, t.submitter_hash, t.roster, t.logo IS NOT NULL AS has_logo,
        JSON_EXTRACT(b.state, '$.checkInSeeding') IS NOT NULL AS uses_checkin_seeds
      FROM valorant_teams t JOIN valorant_team_intake i ON i.bracket_id = t.bracket_id
      JOIN event_brackets b ON b.id = t.bracket_id WHERE i.event_id = ?
      AND ${byReference ? "t.reference_code" : "t.captain_id"} = ? AND (? IS NULL OR b.guild_id = ?)`,
    [valorantEventId, byReference ? scope.reference : scope.captainId, scope.guildId ?? null, scope.guildId ?? null]);
    if (!rows[0]) communityError(byReference ? "Signup not found." : "This Discord account is not the captain of a registered team.", 404);
    const entry = rows[0];
    return operation({ c, entry, roster: decodeValorantRoster(entry.roster), settings: event.settings });
  });
}

function requireActiveEvent(settings: EventSettings) {
  if (["closed", "complete"].includes(settings.status)) communityError("This event is closed.");
}

function requireFullTeam(roster: ValorantRoster) {
  if (roster.withdrawal) communityError("An organiser removed this team from the tournament. Contact staff if you need help.");
  if (!isApprovedValorantEntry(roster)) communityError("Only approved tournament entries can check in.");
  if (!valorantRosterSummary(roster).seeded) communityError("Team check-in requires five starters.");
}

async function saveRoster(c: PoolConnection, entry: Entry, roster: ValorantRoster, logo: Buffer | null = null) {
  await c.execute("UPDATE valorant_teams SET roster = ?, logo = COALESCE(?, logo) WHERE bracket_id = ? AND reference_code = ?",
    [JSON.stringify(roster), logo, entry.bracket_id, entry.reference_code]);
}

export function checkInValorantCaptain(guildId: string, captainId: string) {
  return withEntry({ guildId, captainId }, async ({ c, entry, roster, settings }) => {
    requireFullTeam(roster);
    if (roster.checkIn?.checkedAt) return { teamName: entry.team_name, checkedAt: roster.checkIn.checkedAt, phase: roster.checkIn.phase, alreadyRecorded: true };
    const now = Date.now();
    const window = tournamentCheckInWindow(settings, now);
    if (window.status !== "open" && window.status !== "late") {
      const error = window.status === "upcoming" && window.opensAt
        ? `Check-in opens <t:${Math.floor(Date.parse(window.opensAt) / 1000)}:F>.`
        : window.status === "unconfigured" ? "The organisers haven’t opened team check-in yet." : "The check-in window has closed. Contact an organiser if you need help.";
      communityError(error);
    }
    const before = roster.checkIn;
    const checkedAt = new Date(now).toISOString();
    const phase = window.status === "late" ? "late" : "on-time";
    roster.checkIn = { revision: randomUUID(), checkedAt, source: "captain", reason: null, phase };
    await saveRoster(c, entry, roster);
    const actor = { guildId, actorId: captainId, actorName: entry.captain_username };
    if (entry.uses_checkin_seeds) await reseedAfterCheckIn(c, entry.bracket_id, actor, settings);
    await auditTournamentTeam(c, entry.bracket_id, actor,
      "team_checkin", entry.reference_code, before, roster.checkIn);
    return { teamName: entry.team_name, checkedAt, phase, alreadyRecorded: false };
  });
}

export function overrideValorantCheckIn(actor: StaffActor, reference: string, revision: string | null, checked: boolean, reason: string) {
  return withEntry({ reference, guildId: actor.guildId }, async ({ c, entry, roster, settings }) => {
    requireActiveEvent(settings);
    requireFullTeam(roster);
    if (Boolean(roster.checkIn?.checkedAt) === checked) return { checkIn: valorantCheckInStatus(roster) };
    if ((roster.checkIn?.revision ?? null) !== revision) communityError("Check-in status changed. Reload the team before saving.");
    const before = roster.checkIn;
    roster.checkIn = { revision: randomUUID(), checkedAt: checked ? new Date().toISOString() : null, source: "staff", reason };
    await saveRoster(c, entry, roster);
    if (entry.uses_checkin_seeds) await reseedAfterCheckIn(c, entry.bracket_id, actor, settings);
    await auditTournamentTeam(c, entry.bracket_id, actor, "team_checkin", reference, before, roster.checkIn);
    return { checkIn: valorantCheckInStatus(roster) };
  });
}

export function claimValorantReminder(actor: StaffActor, reference: string) {
  return withEntry({ reference, guildId: actor.guildId }, async ({ c, entry, roster, settings }) => {
    requireFullTeam(roster);
    if (roster.reminder) return { status: roster.reminder.status === "claimed" ? "unconfirmed" : roster.reminder.status };
    if (roster.checkIn?.checkedAt) communityError("This team has already checked in.");
    const window = tournamentCheckInWindow(settings);
    if (!["open", "late", "upcoming"].includes(window.status) || !window.opensAt || !window.closesAt) {
      communityError("Set an upcoming or open check-in window before sending a reminder.");
    }
    const attempt = randomUUID();
    roster.reminder = { attempt, status: "claimed", at: new Date().toISOString() };
    await saveRoster(c, entry, roster);
    await auditTournamentTeam(c, entry.bracket_id, actor, "checkin_reminder", reference, null, { attempt, status: "claimed" });
    return { status: "claimed", attempt, captainId: entry.captain_id, opensAt: window.opensAt, closesAt: window.closesAt,
      onTimeClosesAt: window.onTimeClosesAt };
  });
}

export function finishValorantReminder(actor: StaffActor, reference: string, attempt: string, status: "sent" | "failed" | "unconfirmed") {
  return withEntry({ reference, guildId: actor.guildId }, async ({ c, entry, roster }) => {
    if (roster.reminder?.attempt !== attempt) communityError("Reminder attempt was not found.", 404);
    if (roster.reminder.status !== "claimed") return { status: roster.reminder.status };
    const before = { ...roster.reminder };
    roster.reminder.status = status;
    await saveRoster(c, entry, roster);
    await auditTournamentTeam(c, entry.bracket_id, actor, "checkin_reminder", reference, before, roster.reminder);
    return { status };
  });
}

function details(entry: Entry, roster: ValorantRoster) {
  const players = roster.players.map((player) => ({ riotId: player.riotId, trackerUrl: player.trackerUrl, substitute: false }));
  if (roster.substitute) players.push({ riotId: roster.substitute.riotId, trackerUrl: roster.substitute.trackerUrl, substitute: true });
  const revision = communityHash(`valorant-details:${JSON.stringify([entry.reference_code, roster])}`);
  return { reference: entry.reference_code, name: entry.team_name, entryType: roster.entryType, players, revision,
    contactNote: roster.contactNote ?? "", hasLogo: Boolean(entry.has_logo) };
}

export function valorantSignupDetails(reference: string, voterHash: string, change?: {
  revision: string; trackers: string[]; contactNote: string; logo: ValorantTeamInput["logo"];
}) {
  return withEntry({ reference }, async ({ c, entry, roster, settings }) => {
    if (entry.submitter_hash !== voterHash) communityError("Signup not found.", 404);
    const current = details(entry, roster);
    if (!change) return current;
    if (roster.withdrawal) communityError("An organiser removed this team from the tournament. Contact staff if you need help.");
    requireActiveEvent(settings);
    if (current.revision !== change.revision) communityError("Signup details changed. Reload them before saving.");
    if (change.trackers.length !== current.players.length) communityError("The roster changed. Reload it before saving.");
    const slots = [...roster.players, ...(roster.substitute ? [roster.substitute] : [])];
    for (let index = 0; index < change.trackers.length; index++) {
      const slot = slots[index];
      const value = change.trackers[index];
      if (!value) {
        slot.trackerUrl = null;
        continue;
      }
      const player = teamPlayerSchema.safeParse(value);
      if (!player.success || !player.data.trackerUrl || normalizeTeamIdentity(player.data.riotId) !== normalizeTeamIdentity(slot.riotId)) {
        communityError(`Use a Valorant Tracker link for the existing Riot ID in slot ${index + 1}.`, 400);
      }
      slot.trackerUrl = player.data.trackerUrl;
    }
    if (change.logo && roster.entryType !== "team") communityError("Only team signups can include a logo.", 400);
    const logo = await sanitizeTeamLogo(change.logo);
    roster.contactNote = change.contactNote;
    roster.detailsRevision = randomUUID();
    await saveRoster(c, entry, roster, logo);
    if (logo) entry.has_logo = 1;
    return details(entry, roster);
  });
}
