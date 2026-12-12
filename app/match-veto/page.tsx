import type { Metadata } from "next";
import { CaptainVeto } from "./CaptainVeto";
import "./match-veto.css";

export const metadata: Metadata = { title: "Captain veto | Xenon Esports", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer" };

export default function MatchVetoPage() {
  return <main className="veto-page"><CaptainVeto view="veto" /></main>;
}
