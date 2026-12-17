export const competitiveDivisions = [
  {
    title: "Valorant",
    status: "In development",
    description: "A disciplined competitive lane being shaped around player standards, leadership and sustainable team support.",
  },
  {
    title: "Rocket League",
    status: "Rosters signed",
    description: "Two competitive rosters are signed, with a dedicated coach and team manager in place.",
  },
];

type RocketLeagueRoster = {
  id: string;
  name: string;
  description: string;
  players: readonly string[];
  staff: readonly { role: string; name?: string }[];
};

export const rocketLeagueRosters: readonly RocketLeagueRoster[] = [
  {
    id: "main-roster",
    name: "Main roster",
    description: "Xenon’s first competitive Rocket League team.",
    players: [],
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
