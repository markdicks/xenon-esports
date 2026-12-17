import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamsView } from "./teams-view";

export const metadata: Metadata = {
  title: "Teams | Xenon Esports",
  description: "Meet Xenon’s Rocket League rosters and team staff, and follow the development of our VALORANT division.",
  alternates: { canonical: "/teams" },
  robots: { index: false, follow: false },
};

export default async function TeamsPage() {
  const rocketLeagueRosters = process.env.NODE_ENV === "development"
    ? await (await import("./rosters")).getRocketLeagueRosters()
    : notFound();

  return <TeamsView rocketLeagueRosters={rocketLeagueRosters} />;
}
