import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamsView } from "./teams-view";

export const metadata: Metadata = {
  title: "Teams | Xenon Esports",
  description: "Meet Xenon’s Rocket League and VALORANT rosters.",
  alternates: { canonical: "/teams" },
  robots: { index: false, follow: false },
};

export default async function TeamsPage() {
  const rosters = process.env.NODE_ENV === "development"
    ? await (await import("./rosters")).getTeamRosters()
    : notFound();

  return <TeamsView rosters={rosters} />;
}
