import { createHash } from "node:crypto";
import type { StaticImageData } from "next/image";
import { unstable_cache } from "next/cache";
import { getManagementConfig } from "@/lib/discord-management";
import { getWebsiteRoster } from "@/lib/discord-roster";
import { teamStaffDirectorySchema, teamStaffPositions, type websiteRosterSlots } from "@/lib/team-roster-contract";
import laxiinhoAvatar from "./_assets/laxiinho.png";

const platformNames = { youtube: "YouTube", twitch: "Twitch", tiktok: "TikTok", instagram: "Instagram" } as const;
const staffTitles = { coaches: "Coach", managers: "Team manager" } as const;

export type TeamPlayer = {
  name: string;
  role?: string;
  avatar?: StaticImageData | string;
  socials?: readonly { platform: typeof platformNames[keyof typeof platformNames]; url: string }[];
};

export type TeamCoach = Omit<TeamPlayer, "role"> & {
  id: string;
  bio?: string;
};

export type TeamRoster = {
  id: typeof websiteRosterSlots[number];
  name: string;
  description?: string;
  players: readonly TeamPlayer[];
  staff: readonly { role: string; name?: string }[];
  coaches?: readonly TeamCoach[];
};

const rocketLeagueRosters: readonly TeamRoster[] = [
  {
    id: "main-roster",
    name: "Conspiracy",
    description: "Xenon’s main competitive Rocket League roster.",
    players: [
      {
        name: "Laxiinho",
        role: "Captain",
        avatar: laxiinhoAvatar,
        socials: [
          { platform: "YouTube", url: "https://www.youtube.com/@laxiinho" },
          { platform: "TikTok", url: "https://www.tiktok.com/@laxiinho" },
        ],
      },
    ],
    staff: [{ role: "Coach" }, { role: "Team manager" }],
  },
  {
    id: "second-roster",
    name: "Second roster",
    description: "Our second signed team will follow the main roster’s approach to practice and development.",
    players: [],
    staff: [],
  },
];

async function getDiscordTeamStaff(guildId: string) {
  const token = process.env.WEBSITE_BOT_TOKEN;
  if (!token || !process.env.DISCORD_BOT_URL) return null;
  try {
    const origin = new URL(process.env.DISCORD_BOT_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if ((origin.protocol !== "https:" && !(local && origin.protocol === "http:")) || origin.username || origin.password) return null;
    const response = await fetch(new URL("/api/website/team-staff", origin), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(11_000),
    });
    if (!response.ok) return null;
    const parsed = teamStaffDirectorySchema.safeParse(await response.json());
    return parsed.success && parsed.data.guildId === guildId ? parsed.data.rosters : null;
  } catch {
    return null;
  }
}

const getCachedDiscordTeamStaff = unstable_cache(getDiscordTeamStaff, ["xenon-competitive-staff-v2"], { revalidate: 60 });

export async function getTeamRosters(previewGuildId?: string): Promise<readonly TeamRoster[]> {
  try {
    const configuredGuild = process.env.DISCORD_GUILD_ID;
    const guildId = previewGuildId || configuredGuild || (await getWebsiteRoster()).guild?.id;
    if (!guildId || !/^\d{17,20}$/.test(guildId)) return rocketLeagueRosters;
    const { config } = await getManagementConfig(guildId);
    const competitive = config?.pillars.find(({ key }) => key === "competitive");
    const teams = competitive?.teams || [];
    const shared = competitive?.staffRoles;
    const linkedPositions = (team: typeof teams[number]) =>
      teamStaffPositions.filter((position) => shared?.[position].length || team.staffRoles?.[position].length);
    const needsDiscordStaff = teams.some((team) => team.status === "active" && team.websiteRoster && linkedPositions(team).length);
    const staffDirectory = needsDiscordStaff
      ? await (previewGuildId ? getDiscordTeamStaff(guildId) : getCachedDiscordTeamStaff(guildId)) : null;
    const coachProfiles = new Map((competitive?.coachProfiles || []).map((profile) => [profile.discordId, profile]));
    const displayCoaches = (team: typeof teams[number]): TeamCoach[] => {
      if (team.status !== "active" || !team.websiteRoster || !linkedPositions(team).includes("coaches")) return [];
      return (staffDirectory?.[team.websiteRoster]?.coachMembers || []).map(({ id, name }) => {
        const profile = coachProfiles.get(id);
        return {
          // A stable website anchor without exposing the coach's Discord account ID.
          id: createHash("sha256").update(`xenon-coach:${id}`).digest("hex").slice(0, 20),
          name,
          bio: profile?.bio || undefined,
          avatar: profile?.avatar ? `data:image/webp;base64,${profile.avatar}` : undefined,
          socials: profile?.socials.map(({ platform, url }) => ({ platform: platformNames[platform], url })),
        };
      });
    };
    const displayStaff = (team: typeof teams[number], fallback: TeamRoster["staff"] = []): TeamRoster["staff"] => {
      if (team.status !== "active" || !team.websiteRoster) return [];
      if (!shared && !team.staffRoles) return fallback;
      const staff = staffDirectory?.[team.websiteRoster];
      return linkedPositions(team).map((position) => ({
        role: staffTitles[position],
        name: staff ? staff[position].join(", ") || "No members assigned" : "Discord names temporarily unavailable",
      }));
    };
    const displayPlayers = (team: typeof teams[number]): TeamPlayer[] => team.status !== "active" ? [] : (team.players || [])
      .filter(({ pending }) => !pending)
      .map(({ name, role, avatar, socials }) => ({
        name, role: role ?? undefined, avatar: avatar ? `data:image/webp;base64,${avatar}` : undefined,
        socials: socials.map(({ platform, url }) => ({ platform: platformNames[platform], url })),
      }));
    const rosters = rocketLeagueRosters.map((roster) => {
      const team = teams.find(({ websiteRoster }) => websiteRoster === roster.id);
      return team ? { ...roster, name: team.name, players: displayPlayers(team), staff: displayStaff(team, roster.staff), coaches: displayCoaches(team) } : roster;
    });
    const valorant = teams.find(({ websiteRoster, status }) => websiteRoster === "valorant-roster" && status === "active");
    if (valorant) rosters.push({ id: "valorant-roster", name: valorant.name, players: displayPlayers(valorant), staff: displayStaff(valorant), coaches: displayCoaches(valorant) });
    return rosters;
  } catch (error) {
    if (previewGuildId) throw error;
    return rocketLeagueRosters;
  }
}
