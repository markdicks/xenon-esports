import type { Metadata } from "next";
import { BroadcastBracket } from "@/components/brackets/BroadcastBracket";
import { bracketId } from "@/lib/bracket-contract";
import "./overlay.css";

export const metadata: Metadata = {
  title: "OBS bracket overlay | Xenon Esports",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default async function OverlayPage({ params }: { params: Promise<{ id: string }> }) {
  const parsed = bracketId.safeParse((await params).id);
  return <BroadcastBracket key={parsed.success ? parsed.data : "waiting"} id={parsed.success ? parsed.data : null} />;
}
