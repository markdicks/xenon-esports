import type { Metadata } from "next";
import { CaptainVeto } from "../match-veto/CaptainVeto";
import "../match-veto/match-veto.css";

export const metadata: Metadata = { title: "Captain match room | Xenon Esports", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer" };

export default function MatchRoomPage() {
  return <main className="veto-page"><CaptainVeto view="room" /></main>;
}
