import type { Metadata } from "next";
import { TeamsView } from "./teams-view";
import { getTeamRosters } from "./rosters";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Teams | Xenon Esports",
  description: "Meet Xenon’s Rocket League and VALORANT players, teams and coaches.",
  alternates: { canonical: "/teams" },
};

export default async function TeamsPage() {
  return <TeamsView rosters={await getTeamRosters()} />;
}
