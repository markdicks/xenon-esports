"use client";

import { useEffect, useState } from "react";
import type { RocketLeagueRoster } from "../rosters";
import { TeamsView } from "../teams-view";

export function TeamsPreview({ origins }: { origins: readonly string[] }) {
  const [rosters, setRosters] = useState<readonly RocketLeagueRoster[] | null>(null);

  useEffect(() => {
    if (window.parent === window) return;
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || !origins.includes(event.origin) || event.data?.type !== "xenon-teams-preview") return;
      if (Array.isArray(event.data.rosters)) setRosters(event.data.rosters);
    };
    window.addEventListener("message", receive);
    for (const origin of origins) window.parent.postMessage({ type: "xenon-teams-preview-ready" }, origin);
    return () => window.removeEventListener("message", receive);
  }, [origins]);

  if (rosters) return <TeamsView rocketLeagueRosters={rosters} />;
  return <main className="mx-auto max-w-2xl px-5 py-16 text-steel" role="status">Open the Teams preview from the Xenon bot dashboard.</main>;
}
