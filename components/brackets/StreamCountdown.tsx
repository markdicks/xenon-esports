"use client";

import { useEffect, useState } from "react";
import type { TournamentCountdowns } from "@/lib/tournament-schedule";
import type { IntermissionDetails, IntermissionStream } from "@/lib/stream-intermission";

type CountdownClock = { target: TournamentCountdowns[keyof TournamentCountdowns]; offset: number; details?: IntermissionDetails };

export function formatCountdown(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function useStreamCountdown(kind: keyof TournamentCountdowns, stream?: IntermissionStream) {
  const [clock, setClock] = useState<CountdownClock | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tournament = new URLSearchParams(location.search).get("tournament");
    if (!tournament || !/^[a-f0-9]{24}$/.test(tournament)) return;
    const query = new URLSearchParams();
    if (kind === "intermission") query.set("view", "intermission");
    if (stream) query.set("stream", stream);
    const search = query.toString();
    const endpoint = `/api/brackets/${tournament}/countdowns${search ? `?${search}` : ""}`;

    let stopped = false;
    let request: AbortController | null = null;
    async function refresh() {
      if (stopped || document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const deadline = window.setTimeout(() => controller.abort(), 4500);
      const sentAt = Date.now();
      try {
        const response = await fetch(endpoint, {
          cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
        });
        if (stopped) return;
        if (response.status === 404) {
          setClock(null);
          return;
        }
        if (!response.ok) throw Error("Broadcast temporarily unavailable");
        const data = await response.json() as TournamentCountdowns & { serverTime: number; details?: IntermissionDetails };
        const receivedAt = Date.now();
        const target = data[kind];
        if (stopped || !Number.isFinite(data.serverTime)) return;
        setClock({ target: target && Number.isFinite(Date.parse(target.startsAt)) ? target : null,
          offset: data.serverTime - (sentAt + receivedAt) / 2, details: data.details });
        setNow(receivedAt);
      } catch {
        // A delayed starting slate can retain its clock. An intermission must not advertise a stale matchup.
        if (!stopped && kind === "intermission") setClock(null);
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
  }, [kind, stream]);

  const seconds = clock?.target && now !== null ? Math.max(0, Math.ceil((Date.parse(clock.target.startsAt) - now - clock.offset) / 1000)) : null;
  return { seconds, target: clock?.target, details: clock?.details };
}

export function StreamCountdown({ kind, fallback }: { kind: keyof TournamentCountdowns; fallback: string }) {
  const { target, seconds } = useStreamCountdown(kind);
  if (!target || seconds === null) return <p>{fallback}</p>;
  return <div className="obs-countdown">
    <p>{target.label}</p>
    <span role="timer" aria-label={kind === "intermission" ? "Time until the next match" : "Time until the broadcast starts"}>{formatCountdown(seconds)}</span>
  </div>;
}
