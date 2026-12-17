import type { NewsArticle } from "@/data/news";

export const rocketLeagueNews: NewsArticle[] = [
  {
    title: "Xenon signs its first Rocket League roster",
    slug: "xenon-signs-first-rocket-league-roster",
    date: "2026-12-17",
    category: "Rocket League",
    status: "published",
    summary: "Xenon’s main Rocket League roster is signed, with a coach and team manager in place.",
    content: [
      "After opening Rocket League recruitment in November, we’ve signed our first roster. The players will form Xenon’s main competitive Rocket League team as we head into 2027.",
      "A coach and team manager have joined the division alongside the players. That gives the roster people to turn to for feedback and someone to keep the schedule and team communication organised.",
      "We’ll introduce the players once their names are ready to share.",
    ],
    related: ["xenon-signs-rocket-league-coach", "xenon-signs-rocket-league-manager", "xenon-signs-second-rocket-league-roster"],
  },
  {
    title: "Xenon signs a second Rocket League roster",
    slug: "xenon-signs-second-rocket-league-roster",
    artworkAccent: "ion",
    date: "2026-12-17",
    category: "Rocket League",
    status: "published",
    summary: "A second roster joins Xenon’s Rocket League division and will follow the main team’s approach to development.",
    content: [
      "Two Rocket League teams are now signed to Xenon. The second roster will follow the same approach as the main team, with practice, feedback and clear communication as the starting point.",
      "We’ll introduce both lineups when their player announcements are ready.",
    ],
    related: ["xenon-signs-first-rocket-league-roster"],
  },
  {
    title: "Xenon brings in a Rocket League coach",
    slug: "xenon-signs-rocket-league-coach",
    artworkAccent: "blue",
    date: "2026-12-17",
    category: "Rocket League",
    status: "published",
    summary: "A dedicated coach joins Xenon as its first Rocket League roster comes together.",
    content: [
      "Xenon has signed a coach for its Rocket League division. With the main roster in place, the players have someone to help them look back at games and work out what to take into the next practice.",
      "That’s the role we want coaching to play from the start. When the team spots a recurring issue, the players should be able to agree on what to work on together and use practice to see what changes.",
    ],
    related: ["xenon-signs-first-rocket-league-roster", "xenon-signs-rocket-league-manager"],
  },
  {
    title: "A team manager joins Xenon’s Rocket League division",
    slug: "xenon-signs-rocket-league-manager",
    artworkAccent: "violet",
    date: "2026-12-17",
    category: "Rocket League",
    status: "published",
    summary: "The new manager will be the main point of contact for Rocket League scheduling and team coordination.",
    content: [
      "We’ve signed a team manager for Rocket League. Their job is to keep track of when people can play, get schedule changes to the right people and make sure the roster knows what’s coming up.",
      "With two rosters signed, having one point of contact for those details matters. It gives the players and coach room to focus on what happens in practice and in games.",
    ],
    related: ["xenon-signs-first-rocket-league-roster", "xenon-signs-second-rocket-league-roster"],
  },
];
