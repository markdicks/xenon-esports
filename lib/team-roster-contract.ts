import { z } from "zod";
import { normalizeConfigValue } from "@/lib/site-config-validation";

export const competitiveTeamLimit = 10;
export const websiteRosterSlots = ["main-roster", "second-roster", "valorant-roster"] as const;
export const teamStaffPositions = ["coaches", "managers"] as const;
const discordId = z.string().regex(/^\d{17,20}$/);
const staffRoleIds = z.array(discordId).max(10).refine((ids) => new Set(ids).size === ids.length);
export const teamStaffRolesSchema = z.object({ coaches: staffRoleIds, managers: staffRoleIds }).strict();
const staffNames = z.array(z.string().trim().min(1).max(100));
export const teamStaffDirectorySchema = z.object({
  guildId: discordId,
  rosters: z.partialRecord(z.enum(websiteRosterSlots), z.object({ coaches: staffNames, managers: staffNames }).strict()),
}).strict();
const platforms = ["youtube", "twitch", "tiktok", "instagram"] as const;
const label = (maximum: number) => z.string().trim().min(1).max(maximum).refine((value) => !/[\x00-\x1f\x7f]/.test(value));
const base64 = z.string().min(4).max(20_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);

const rosterSocialSchema = z.object({ platform: z.enum(platforms), url: z.string().max(512) }).strict().superRefine(({ platform, url }, ctx) => {
  try { normalizeConfigValue(`social.${platform}`, url); }
  catch { ctx.addIssue({ code: "custom", path: ["url"], message: "Use a public link on the selected platform." }); }
});

export const teamPlayersSchema = z.array(z.object({
  discordId, name: label(80), role: label(40).nullable(),
  avatar: base64.nullable(), pending: z.enum(["adding", "removing"]).optional(),
  socials: z.array(rosterSocialSchema).max(platforms.length)
    .refine((socials) => new Set(socials.map(({ platform }) => platform)).size === socials.length),
}).strict()).max(10).refine((players) => new Set(players.map(({ discordId }) => discordId)).size === players.length);
