import type { Metadata } from "next";
import { BroadcastBracket } from "@/components/brackets/BroadcastBracket";
import { BroadcastBracketOverview } from "@/components/brackets/BroadcastBracketOverview";
import { bracketId } from "@/lib/bracket-contract";
import "./overlay.css";

export const metadata: Metadata = {
  title: "OBS bracket overlay | Xenon Esports",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default async function OverlayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string | string[] }> }) {
  const [{ id }, { view }] = await Promise.all([params, searchParams]);
  const parsed = bracketId.safeParse(id).data ?? null;
  const key = parsed ?? "waiting";
  return view === "overview" ? <BroadcastBracketOverview key={key} id={parsed} /> : <BroadcastBracket key={key} id={parsed} />;
}
