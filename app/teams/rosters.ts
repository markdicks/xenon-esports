import type { StaticImageData } from "next/image";
import laxiinhoAvatar from "./_assets/laxiinho.png";

type RocketLeaguePlayer = {
  name: string;
  role?: string;
  avatar?: StaticImageData;
  socials?: readonly { platform: "YouTube" | "Twitch" | "TikTok"; url: string }[];
};

type RocketLeagueRoster = {
  id: string;
  name: string;
  description: string;
  players: readonly RocketLeaguePlayer[];
  staff: readonly { role: string; name?: string }[];
};

export const rocketLeagueRosters: readonly RocketLeagueRoster[] = [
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
