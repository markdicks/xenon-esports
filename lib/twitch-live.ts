import "server-only";
import { z } from "zod";

const loginPattern = /^[a-z0-9_]{1,25}$/;
const defaultCreatorLogins = ["sparkycracked", "mango0o_za"];
const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() });
const responseSchema = z.object({ data: z.array(z.object({
  user_login: z.string(), user_name: z.string(), type: z.string(), title: z.string(), game_name: z.string(),
})).max(100) });

export type LiveCreator = { login: string; name: string; title: string; game: string };

let token: { value: string; expiresAt: number } | undefined;
let recent: { creators: LiveCreator[]; expiresAt: number } | undefined;
let pending: Promise<LiveCreator[]> | undefined;

async function readLiveCreators(clientId: string, secret: string, logins: string[]) {
  const signal = AbortSignal.timeout(2500);
  if (!token || token.expiresAt <= Date.now()) {
    const response = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST", signal, cache: "no-store", redirect: "error",
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials" }),
    });
    if (!response.ok) throw new Error("Twitch authentication unavailable");
    const { access_token, expires_in } = tokenSchema.parse(await response.json());
    token = { value: access_token, expiresAt: Date.now() + Math.max(0, expires_in - 60) * 1000 };
  }

  const url = new URL("https://api.twitch.tv/helix/streams");
  for (const login of logins) url.searchParams.append("user_login", login);
  url.searchParams.set("first", String(logins.length));
  const response = await fetch(url, {
    signal, cache: "no-store", redirect: "error", headers: { "Client-Id": clientId, Authorization: `Bearer ${token.value}` },
  });
  if (response.status === 401) token = undefined;
  if (!response.ok) throw new Error("Twitch stream status unavailable");

  const { data } = responseSchema.parse(await response.json());
  const live = new Map(data.filter((stream) => stream.type === "live").map((stream) => [stream.user_login, stream]));
  return logins.flatMap((login) => {
    const stream = live.get(login);
    return stream ? [{ login, name: stream.user_name.trim().slice(0, 40) || login,
      title: stream.title.trim().slice(0, 140), game: stream.game_name.trim().slice(0, 80) }] : [];
  });
}

export async function getLiveCreators(): Promise<LiveCreator[]> {
  const clientId = process.env.TWITCH_CLIENT_ID?.trim();
  const secret = process.env.TWITCH_CLIENT_SECRET?.trim();
  const configuredLogins = process.env.TWITCH_CREATOR_LOGINS?.toLowerCase().split(/[\s,]+/).filter((login) => loginPattern.test(login));
  const logins = Array.from(new Set(configuredLogins ?? defaultCreatorLogins)).slice(0, 100);
  if (!clientId || !secret || !logins.length) return [];
  if (recent && recent.expiresAt > Date.now()) return recent.creators;

  pending ??= readLiveCreators(clientId, secret, logins)
    .then((creators) => {
      recent = { creators, expiresAt: Date.now() + 60_000 };
      return creators;
    })
    .catch(() => {
      recent = { creators: [], expiresAt: Date.now() + 15_000 };
      return [];
    })
    .finally(() => { pending = undefined; });
  return pending;
}
