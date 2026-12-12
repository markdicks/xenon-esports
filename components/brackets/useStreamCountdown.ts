"use client";

import { useEffect, useState } from "react";
import type { TournamentCountdowns } from "@/lib/tournament-schedule";
import type { IntermissionDetails, IntermissionStream, IntermissionView } from "@/lib/stream-intermission";

type CountdownClock = { target: TournamentCountdowns[keyof TournamentCountdowns]; offset: number; details?: IntermissionDetails };

export function formatCountdown(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

export function useStreamCountdown(kind: keyof TournamentCountdowns, stream?: IntermissionStream, view: IntermissionView = "intermission") {
  const [clock, setClock] = useState<CountdownClock | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tournament = new URLSearchParams(location.search).get("tournament");
    if (!tournament || !/^[a-f0-9]{24}$/.test(tournament)) return;
    const query = new URLSearchParams();
    query.set("view", view);
    if (stream) query.set("stream", stream);
    const search = query.toString();
    const endpoint = `/api/brackets/${tournament}/countdowns${search ? `?${search}` : ""}`;

    let stopped = false;
    let request: AbortController | null = null;
    const background = view !== "intermission";
    async function refresh() {
      if (stopped || (!background && document.hidden) || request) return;
      const controller = new AbortController();
      request = controller;
      const deadline = window.setTimeout(() => controller.abort(), 4500);
      const sentAt = Date.now();
      try {
        const response = await fetch(background ? `${endpoint}&refresh=${sentAt}` : endpoint, {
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
        if (stopped) return;
        if (!Number.isFinite(data.serverTime)) throw Error("Broadcast response unavailable");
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
    const tick = view === "animated-intermission" ? undefined : window.setInterval(() => setNow(Date.now()), 250);
    document.addEventListener("visibilitychange", refresh);
    if (background) {
      window.addEventListener("obsSourceActiveChanged", refresh);
      window.addEventListener("obsSourceVisibleChanged", refresh);
    }
    return () => {
      stopped = true;
      request?.abort();
      window.clearInterval(refreshTimer);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", refresh);
      if (background) {
        window.removeEventListener("obsSourceActiveChanged", refresh);
        window.removeEventListener("obsSourceVisibleChanged", refresh);
      }
    };
  }, [kind, stream, view]);

  const seconds = clock?.target && now !== null ? Math.max(0, Math.ceil((Date.parse(clock.target.startsAt) - now - clock.offset) / 1000)) : null;
  return { seconds, startsAt: clock?.target?.startsAt, details: clock?.details };
}
