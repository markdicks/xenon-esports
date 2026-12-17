const divisions = ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ascendant", "Immortal"] as const;
const ranks = [...divisions.flatMap((division) => [1, 2, 3].map((tier) => `${division} ${tier}`)), "Radiant"];

export type RankSample = { rank: string | null; rr: number | null; change: number | null; checkedAt: string; error?: string };
export const riotKey = (id: string) => id.normalize("NFKC").toLowerCase();

export function rankPoints(sample?: RankSample) {
  const tier = sample?.rank ? ranks.indexOf(sample.rank) : -1;
  return tier < 0 || sample?.rr == null || sample.error ? null : tier * 100 + Math.min(sample.rr, 99);
}

export function averageRank(points: readonly (number | null)[]) {
  if (!points.length || points.some((point) => point === null)) return null;
  const value = points.reduce<number>((total, point) => total + (point ?? 0), 0) / points.length;
  return { points: value, rank: ranks[Math.floor(value / 100)], rr: Math.floor(value) % 100 };
}

export function parseValorantRank(body: string, checkedAt = new Date().toISOString()): RankSample {
  const parts = /^([A-Za-z]+(?: [1-3])?)\s*:\s*(\d{1,5}) RR(?:\s*\[([+-]?\d{1,5})\])?$/i.exec(body.trim());
  const rank = ranks.find((value) => value.toLowerCase() === parts?.[1].toLowerCase());
  if (parts && rank) return { rank, rr: Number(parts[2]), change: parts[3] === undefined ? null : Number(parts[3]), checkedAt };
  return { rank: null, rr: null, change: null, checkedAt, error: /^unranked\b/i.test(body.trim())
    ? "Unranked" : "Rank unavailable. Check the Riot ID or try again." };
}

const pending = new Map<string, Promise<RankSample>>();
let retryAt = 0;
export async function lookupValorantRank(riotId: string, rehearsal = false): Promise<RankSample> {
  const checkedAt = new Date().toISOString();
  if (rehearsal) {
    const number = [...riotKey(riotId)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    return { rank: ranks[7 + number % 10], rr: number % 100, change: number % 21 - 10, checkedAt };
  }
  const unavailable = (error: string): RankSample => ({ rank: null, rr: null, change: null, checkedAt, error });
  if (Date.now() < retryAt) return unavailable("Rank service is rate-limited. Try again shortly.");
  const key = riotKey(riotId);
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const request = (async () => {
    try {
      const [name, tag] = riotId.split("#");
      const url = new URL(`https://valorantrank.chat/eu/${encodeURIComponent(name!)}/${encodeURIComponent(tag!)}`);
      url.searchParams.set("onlyRank", "true");
      url.searchParams.set("mmrChange", "true");
      const response = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (response.status === 429) {
        const seconds = Number(response.headers.get("Retry-After")) || 30;
        retryAt = Date.now() + Math.min(300, Math.max(1, seconds)) * 1000;
        return unavailable("Rank service is rate-limited. Try again shortly.");
      }
      if (!response.ok) return unavailable("Rank service is temporarily unavailable.");
      const reader = response.body?.getReader();
      if (!reader) return unavailable("Rank service returned an empty response.");
      const decoder = new TextDecoder();
      let text = "", bytes = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 1024) { await reader.cancel(); return unavailable("Rank service returned an unexpected response."); }
        text += decoder.decode(chunk.value, { stream: true });
      }
      return parseValorantRank(text + decoder.decode(), checkedAt);
    } catch {
      return unavailable("Rank service is temporarily unavailable.");
    }
  })().finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
