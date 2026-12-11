import { z } from "zod";
import { tournamentRegistrationAllowed, type EventSettings } from "@/lib/community-contract";

export const valorantTeamSignupPath = "/events/valorant/signup";
const lateRequestsOpenAt = Date.parse("2026-12-11T00:00:00+02:00");
export const valorantLateRequestsCloseAt = "2026-12-11T15:00:00.000Z";

export function valorantSignupWindow(settings: EventSettings, signupOpen: boolean, now = Date.now(), manuallyClosed = false) {
  if (manuallyClosed) return { open: false, lateRequestOpen: false };
  if (now >= lateRequestsOpenAt) {
    return { open: false, lateRequestOpen: now < Date.parse(valorantLateRequestsCloseAt)
      && settings.status !== "closed" && settings.status !== "complete" };
  }
  return { open: signupOpen && tournamentRegistrationAllowed(settings, now), lateRequestOpen: false };
}
export function valorantTournamentDate(startsAt: string | null, schedule?: EventSettings["tournament"]) {
  if (schedule) {
    const format = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", timeZone: "Africa/Johannesburg" });
    return format.formatRange(new Date(`${schedule.firstDay}T12:00:00+02:00`), new Date(`${schedule.lastDay}T12:00:00+02:00`));
  }
  return startsAt ? new Intl.DateTimeFormat("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" }).format(new Date(startsAt)) : "Saturday";
}
const sastTime = new Intl.DateTimeFormat("en-ZA", { timeStyle: "short", timeZone: "Africa/Johannesburg" });
const sastDate = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", timeZone: "Africa/Johannesburg" });
const sastWeekday = new Intl.DateTimeFormat("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" });
export function valorantScheduleTime(instant: string, includeWeekday = false) {
  const date = new Date(instant);
  return `${(includeWeekday ? sastWeekday : sastDate).format(date)} at ${sastTime.format(date)} SAST`;
}
export function valorantTournamentTime(settings: EventSettings) {
  if (settings.tournament?.lastDayStartsAt && settings.startsAt) {
    return [settings.startsAt, settings.tournament.lastDayStartsAt]
      .map((instant, day) => `Day ${day + 1} · ${valorantScheduleTime(instant, true)}`).join(" · ");
  }
  return settings.tournament && settings.startsAt ? `Starts ${valorantScheduleTime(settings.startsAt)}` : "Time to be announced (SAST)";
}
export function valorantTournamentSchedule(settings: EventSettings) {
  const time = valorantTournamentTime(settings);
  return settings.tournament?.lastDayStartsAt ? time : `${valorantTournamentDate(settings.startsAt, settings.tournament)} · ${time}`;
}
export function valorantRegistrationDeadline(schedule?: EventSettings["tournament"]) {
  if (!schedule) return null;
  const date = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", timeZone: "Africa/Johannesburg" })
    .format(new Date(`${schedule.signupClosesOn}T12:00:00+02:00`));
  return schedule.signupClosesAt ? `${date} at ${sastTime.format(new Date(schedule.signupClosesAt))} SAST` : `${date} (time to be announced)`;
}
export const teamLogoMaxBytes = 512 * 1024;
export const teamLogoTypes = ["image/png", "image/jpeg", "image/webp"] as const;
export const valorantStarters = 5;
export const valorantSignupReference = z.string().regex(/^XEN-VAL-[A-F0-9]{12}$/);
const teamName = z.string().trim().max(80).regex(new RegExp(String.raw`^[^\p{C}]*$`, "u"));
export const staffValorantTeamSchema = z.object({
  teamName: teamName.min(1),
  soloReferences: z.array(valorantSignupReference).min(1).max(valorantStarters),
  captainReference: valorantSignupReference,
}).refine(({ soloReferences, captainReference }) => new Set(soloReferences).size === soloReferences.length && soloReferences.includes(captainReference));
export type StaffValorantTeamInput = z.infer<typeof staffValorantTeamSchema>;
export const staffCheckInReason = z.string().trim().min(3).max(250);
export const checkInReminderResult = z.enum(["sent", "failed", "unconfirmed"]);
export const valorantWithdrawalStatus = z.enum(["withdrawn", "cancelled", "not-participating"]);
export const valorantWithdrawalReason = z.string().trim().max(250);
export type ValorantWithdrawalStatus = z.infer<typeof valorantWithdrawalStatus>;
export const signupContactNote = z.string().trim().max(350);
export const discordId = z.string().regex(/^\d{17,20}$/);
export const captainDiscordSchema = z.string().trim().max(32).transform((value) => {
  return value.replace(/^<@!?(\d{17,20})>$/, "$1").replace(/^@/, "").toLowerCase();
}).pipe(z.string().regex(/^(?:\d{17,20}|[a-z0-9_.]{2,32})$/, "Enter the captain's Discord username or user ID."));

export const normalizeTeamIdentity = (value: string) => value.normalize("NFKC").trim().toLowerCase();

const riotId = z.string().regex(new RegExp(String.raw`^[^#\s\p{C}][^#\p{C}]{1,14}[^#\s\p{C}]#[\p{L}\p{N}]{3,5}$`, "u"));

function trackerRiotId(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.host !== "tracker.gg" || url.username || url.password) return null;
    const match = /^\/valorant\/profile\/riot\/([^/]+)(?:\/overview)?\/?$/.exec(url.pathname);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

export const teamPlayerSchema = z.string().trim().max(400).transform((value, context) => {
  const profile = trackerRiotId(value);
  const parsed = riotId.safeParse(profile || value);
  if (!parsed.success) {
    context.addIssue({ code: "custom", message: "Enter a Riot ID (Name#TAG) or a Valorant Tracker profile link." });
    return z.NEVER;
  }
  const id = parsed.data;
  return { riotId: id, trackerUrl: profile ? `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(id)}/overview` : null };
});

export const teamLogoSchema = z.object({
  type: z.enum(teamLogoTypes),
  base64: z.string().min(4).max(Math.ceil(teamLogoMaxBytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
}).strict().nullable();

export const teamSignupSchema = z.object({
  entryType: z.enum(["solo", "team"]).default("team"),
  teamName: teamName.default(""),
  players: z.array(teamPlayerSchema).min(1, "Enter at least one player.").max(valorantStarters, "Enter up to five starters."),
  substitute: teamPlayerSchema.nullable().default(null),
  captainIndex: z.number().int().min(0).max(valorantStarters - 1),
  captainDiscord: captainDiscordSchema,
  logo: teamLogoSchema,
  requestId: z.string().uuid(),
  website: z.literal("").default(""),
}).strict().superRefine((team, context) => {
  if (team.entryType === "solo" && (team.players.length !== 1 || team.teamName || team.substitute || team.logo)) {
    context.addIssue({ code: "custom", message: "Solo signup is for one player. Choose team signup to enter a team name, roster, substitute or logo." });
  }
  if (team.entryType === "team" && !team.teamName) context.addIssue({ code: "custom", path: ["teamName"], message: "Enter a team name." });
  if (team.captainIndex >= team.players.length) {
    context.addIssue({ code: "custom", path: ["captainIndex"], message: "Choose a starter as captain." });
  }
  const seen = new Set<string>();
  team.players.forEach((player, index) => {
    const key = normalizeTeamIdentity(player.riotId);
    if (seen.has(key)) context.addIssue({ code: "custom", path: ["players", index], message: "Each player must have a different Riot ID." });
    seen.add(key);
  });
  if (team.substitute && seen.has(normalizeTeamIdentity(team.substitute.riotId))) {
    context.addIssue({ code: "custom", path: ["substitute"], message: "The substitute must have a different Riot ID from the starters." });
  }
});

export type ValorantTeamInput = z.output<typeof teamSignupSchema>;
const storedPlayer = z.object({
  riotId, trackerUrl: z.string().nullable(), soloReference: valorantSignupReference.optional(),
}).strict();
const storedRoster = z.object({
  entryType: z.enum(["solo", "team"]),
  players: z.array(storedPlayer).min(1).max(valorantStarters),
  substitute: storedPlayer.nullable(),
  assignedTo: valorantSignupReference.optional(),
  staffCreation: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  contactNote: signupContactNote.optional(),
  detailsRevision: z.string().uuid().optional(),
  lateRequest: z.object({
    status: z.enum(["pending", "approved", "declined"]), requestedAt: z.iso.datetime(),
    reviewedAt: z.iso.datetime().optional(), reviewedBy: z.string().optional(),
  }).strict().optional(),
  withdrawal: z.object({
    status: valorantWithdrawalStatus, reason: valorantWithdrawalReason, at: z.iso.datetime(),
  }).strict().optional(),
  checkIn: z.object({
    revision: z.string().uuid(), checkedAt: z.iso.datetime().nullable(),
    source: z.enum(["captain", "staff"]), reason: staffCheckInReason.nullable(),
    phase: z.enum(["on-time", "late"]).optional(),
  }).strict().optional(),
  reminder: z.object({
    attempt: z.string().uuid(), status: z.enum(["claimed", ...checkInReminderResult.options]), at: z.iso.datetime(),
  }).strict().optional(),
}).strict();
export type ValorantRoster = z.infer<typeof storedRoster>;
export function decodeValorantRoster(value: unknown): ValorantRoster {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return storedRoster.parse(Array.isArray(parsed) ? { entryType: "team", players: parsed, substitute: null } : parsed);
}

export function valorantRosterSummary(roster: ValorantRoster) {
  return { entryType: roster.entryType, starterCount: roster.players.length,
    seeded: !roster.withdrawal && isApprovedValorantEntry(roster) && roster.entryType === "team" && roster.players.length === valorantStarters,
    hasSubstitute: Boolean(roster.substitute), ...(roster.lateRequest ? { requestStatus: roster.lateRequest.status } : {}) };
}

export function isApprovedValorantEntry(roster: ValorantRoster) {
  return !roster.lateRequest || roster.lateRequest.status === "approved";
}

export function valorantCheckInStatus(roster: ValorantRoster) {
  return { checkedAt: roster.checkIn?.checkedAt ?? null, revision: roster.checkIn?.revision ?? null,
    source: roster.checkIn?.source ?? null, phase: roster.checkIn?.phase ?? null,
    reason: roster.checkIn?.reason ?? null, reminder: roster.reminder?.status === "claimed" ? "unconfirmed" : roster.reminder?.status ?? null };
}
export const captainMembershipSchema = z.discriminatedUnion("member", [
  z.object({ member: z.literal(false) }).strict(),
  z.object({ member: z.literal(true), guildId: discordId, id: discordId, username: z.string().min(2).max(32) }).strict(),
]);
export type VerifiedCaptain = Extract<z.infer<typeof captainMembershipSchema>, { member: true }>;
