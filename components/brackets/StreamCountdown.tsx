"use client";

import { useEffect, useState } from "react";
import type { TournamentCountdowns } from "@/lib/tournament-schedule";

type CountdownClock = { target: NonNullable<TournamentCountdowns[keyof TournamentCountdowns]>; offset: number };

function formatCountdown(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function StreamCountdown({ kind, fallback }: { kind: keyof TournamentCountdowns; fallback: string }) {
  const [clock, setClock] = useState<CountdownClock | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tournament = new URLSearchParams(location.search).get("tournament");
    if (!tournament || !/^[a-f0-9]{24}$/.test(tournament)) return;

    let stopped = false;
    let request: AbortController | null = null;
    async function refresh() {
      if (stopped || document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const deadline = window.setTimeout(() => controller.abort(), 4500);
      const sentAt = Date.now();
      try {
        const response = await fetch(`/api/brackets/${tournament}/countdowns`, {
          cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
        });
        if (stopped) return;
        if (response.status === 404) {
          setClock(null);
          return;
        }
        if (!response.ok) return;
        const data = await response.json() as TournamentCountdowns & { serverTime: number };
        const receivedAt = Date.now();
        const target = data[kind];
        if (stopped || !Number.isFinite(data.serverTime)) return;
        setClock(target && Number.isFinite(Date.parse(target.startsAt))
          ? { target, offset: data.serverTime - (sentAt + receivedAt) / 2 } : null);
        setNow(receivedAt);
      } catch {
        // Retain the last known start time during a temporary connection loss.
      } finally {
        window.clearTimeout(deadline);
        request = null;
      }
    }

    void refresh();
    const refreshTimer = window.setInterval(refresh, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      request?.abort();
      window.clearInterval(refreshTimer);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [kind]);

  if (!clock || now === null) return <p>{fallback}</p>;
  const seconds = Math.max(0, Math.ceil((Date.parse(clock.target.startsAt) - now - clock.offset) / 1000));
  return <div className="obs-countdown">
    <p>{clock.target.label}</p>
    <span role="timer" aria-label={kind === "intermission" ? "Time until the next match" : "Time until the broadcast starts"}>{formatCountdown(seconds)}</span>
  </div>;
}
