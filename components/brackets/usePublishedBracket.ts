"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicBracket } from "@/lib/brackets";

export function usePublishedBracket(id: string | null, initial: PublicBracket | null = null, obsOverview = false) {
  const [bracket, setBracket] = useState(initial);
  const [status, setStatus] = useState<"loading" | "ready" | "unpublished" | "unavailable">(initial ? "ready" : "loading");
  const revision = useRef(initial?.revision);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let request: AbortController | undefined;
    let busy = false;
    async function load() {
      if (busy || stopped || (!obsOverview && document.hidden)) return;
      busy = true;
      request = new AbortController();
      const deadline = setTimeout(() => request?.abort(), 6000);
      try {
        const endpoint = `/api/brackets/${id}${obsOverview ? `?overview=${Date.now()}` : ""}`;
        const response = await fetch(endpoint, {
          cache: "no-store", credentials: "omit", redirect: "error",
          signal: request.signal,
          headers: !obsOverview && revision.current ? { "If-None-Match": `"${revision.current}"` } : {},
        });
        if (stopped) return;
        if (response.status === 304) {
          setStatus("ready");
          return;
        }
        if (response.status === 404) {
          revision.current = undefined;
          setBracket(null);
          setStatus("unpublished");
          return;
        }
        if (!response.ok) throw Error("Scores unavailable");
        const value = (await response.json()).bracket as PublicBracket;
        if (stopped) return;
        if (value?.id !== id || typeof value.revision !== "string" ||
            !["single", "double", "rsc-six"].includes(value.state?.format) || !Array.isArray(value.matches)) {
          throw Error("Invalid scores");
        }
        if (obsOverview || revision.current !== value.revision) {
          setBracket(value);
          revision.current = value.revision;
        }
        setStatus("ready");
      } catch {
        if (!stopped) setStatus("unavailable");
      } finally {
        clearTimeout(deadline);
        request = undefined;
        busy = false;
      }
    }
    refresh.current = () => { void load(); };
    refresh.current();
    const timer = setInterval(refresh.current, 5000);
    const resume = () => { if (obsOverview || !document.hidden) void load(); };
    document.addEventListener("visibilitychange", resume);
    if (obsOverview) {
      window.addEventListener("obsSourceActiveChanged", resume);
      window.addEventListener("obsSourceVisibleChanged", resume);
    }
    return () => {
      stopped = true;
      request?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      if (obsOverview) {
        window.removeEventListener("obsSourceActiveChanged", resume);
        window.removeEventListener("obsSourceVisibleChanged", resume);
      }
    };
  }, [id, obsOverview]);
  return { bracket, status, refresh };
}
