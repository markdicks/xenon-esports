import type { StaticImageData } from "next/image";
import { getManagementConfig } from "@/lib/discord-management";
import { getWebsiteRoster } from "@/lib/discord-roster";
import type { websiteRosterSlots } from "@/lib/team-roster-contract";
import laxiinhoAvatar from "./_assets/laxiinho.png";

const platformNames = { youtube: "YouTube", twitch: "Twitch", tiktok: "TikTok", instagram: "Instagram" } as const;

type TeamPlayer = {
  name: string;
  role?: string;
  avatar?: StaticImageData | string;
  socials?: readonly { platform: typeof platformNames[keyof typeof platformNames]; url: string }[];
};

export type TeamRoster = {
  id: typeof websiteRosterSlots[number];
  name: string;
  description?: string;
  players: readonly TeamPlayer[];
  staff: readonly { role: string; name?: string }[];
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

export async function getTeamRosters(previewGuildId?: string): Promise<readonly TeamRoster[]> {
  try {
    const configuredGuild = process.env.DISCORD_GUILD_ID;
    const guildId = previewGuildId || configuredGuild || (await getWebsiteRoster()).guild?.id;
    if (!guildId || !/^\d{17,20}$/.test(guildId)) return rocketLeagueRosters;
    const { config } = await getManagementConfig(guildId);
    const teams = config?.pillars.find(({ key }) => key === "competitive")?.teams || [];
    const displayPlayers = (team: typeof teams[number]): TeamPlayer[] => team.status !== "active" ? [] : (team.players || [])
      .filter(({ pending }) => !pending)
      .map(({ name, role, avatar, socials }) => ({
        name, role: role ?? undefined, avatar: avatar ? `data:image/webp;base64,${avatar}` : undefined,
        socials: socials.map(({ platform, url }) => ({ platform: platformNames[platform], url })),
      }));
    const rosters = rocketLeagueRosters.map((roster) => {
      const team = teams.find(({ websiteRoster }) => websiteRoster === roster.id);
      return team ? { ...roster, name: team.name, players: displayPlayers(team) } : roster;
    });
    const valorant = teams.find(({ websiteRoster, status }) => websiteRoster === "valorant-roster" && status === "active");
    if (valorant) rosters.push({ id: "valorant-roster", name: valorant.name, players: displayPlayers(valorant), staff: [] });
    return rosters;
  } catch (error) {
    if (previewGuildId) throw error;
    return rocketLeagueRosters;
  }
}
