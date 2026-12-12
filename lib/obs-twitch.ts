import type { IntermissionStream } from "@/lib/stream-intermission";

export type ObsTwitchSettings = { channel: string; visible: boolean };
export const emptyObsTwitchSettings: ObsTwitchSettings = { channel: "", visible: false };

export function twitchChannel(value: string): string | null {
  const input = value.trim();
  const url = /^(?:https:\/\/)?(?:www\.)?twitch\.tv\/([a-z0-9_]{1,25})\/?(?:[?#].*)?$/i.exec(input);
  const name = url?.[1] ?? input.replace(/^@/, "");
  return /^[a-z0-9_]{1,25}$/i.test(name) ? name.toLowerCase() : null;
}

export function obsTwitchSettingsKey(stream: IntermissionStream, tournament: string | null) {
  return `xenon-obs-twitch:${tournament && /^[a-f0-9]{24}$/.test(tournament) ? tournament : "preview"}:${stream}`;
}

export function readObsTwitchSettings(value: string | null): ObsTwitchSettings {
  if (!value) return emptyObsTwitchSettings;
  try {
    const data: unknown = JSON.parse(value);
    if (typeof data !== "object" || !data || !("channel" in data) || typeof data.channel !== "string") return emptyObsTwitchSettings;
    const channel = twitchChannel(data.channel);
    return channel ? { channel, visible: "visible" in data && data.visible === true } : emptyObsTwitchSettings;
  } catch {
    return emptyObsTwitchSettings;
  }
}

export function obsTwitchPlayerUrl(channel: string, parent: string) {
  const url = new URL("https://player.twitch.tv/");
  url.search = new URLSearchParams({ channel, parent, autoplay: "true", muted: "true" }).toString();
  return url.toString();
}
