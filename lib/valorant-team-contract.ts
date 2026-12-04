import { z } from "zod";

export const valorantTeamSignupPath = "/events/valorant/signup";
export function valorantTournamentDate(startsAt: string | null) {
  return startsAt ? new Intl.DateTimeFormat("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" }).format(new Date(startsAt)) : "Saturday";
}
export const teamLogoMaxBytes = 512 * 1024;
export const teamLogoTypes = ["image/png", "image/jpeg", "image/webp"] as const;
export const valorantStarters = 5;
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

export const teamSignupSchema = z.object({
  entryType: z.enum(["solo", "team"]).default("team"),
  teamName: z.string().trim().max(80).regex(new RegExp(String.raw`^[^\p{C}]*$`, "u")).default(""),
  players: z.array(teamPlayerSchema).min(1, "Enter at least one player.").max(valorantStarters, "Enter up to five starters."),
  substitute: teamPlayerSchema.nullable().default(null),
  captainIndex: z.number().int().min(0).max(valorantStarters - 1),
  captainDiscord: captainDiscordSchema,
  logo: z.object({
    type: z.enum(teamLogoTypes),
    base64: z.string().min(4).max(Math.ceil(teamLogoMaxBytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).strict().nullable(),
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
const storedPlayer = z.object({ riotId, trackerUrl: z.string().nullable() }).strict();
const storedRoster = z.object({
  entryType: z.enum(["solo", "team"]),
  players: z.array(storedPlayer).min(1).max(valorantStarters),
  substitute: storedPlayer.nullable(),
}).strict();
export type ValorantRoster = z.infer<typeof storedRoster>;
export function decodeValorantRoster(value: unknown): ValorantRoster {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return storedRoster.parse(Array.isArray(parsed) ? { entryType: "team", players: parsed, substitute: null } : parsed);
}

export function valorantRosterSummary(roster: ValorantRoster) {
  return { entryType: roster.entryType, starterCount: roster.players.length,
    seeded: roster.entryType === "team" && roster.players.length === valorantStarters, hasSubstitute: Boolean(roster.substitute) };
}
export const captainMembershipSchema = z.discriminatedUnion("member", [
  z.object({ member: z.literal(false) }).strict(),
  z.object({ member: z.literal(true), guildId: discordId, id: discordId, username: z.string().min(2).max(32) }).strict(),
]);
export type VerifiedCaptain = Extract<z.infer<typeof captainMembershipSchema>, { member: true }>;
