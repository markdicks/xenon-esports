"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { emptyObsTwitchSettings, obsTwitchPlayerUrl, obsTwitchSettingsKey, readObsTwitchSettings, twitchChannel } from "@/lib/obs-twitch";
import type { IntermissionStream } from "@/lib/stream-intermission";

const videoViewport = "(min-width: 1000px) and (min-height: 720px)";
const browserViewport = () => window.matchMedia(videoViewport).matches ? "video" : "compact";
const serverViewport = () => "";

function subscribeViewport(onChange: () => void) {
  const viewport = window.matchMedia(videoViewport);
  viewport.addEventListener("change", onChange);
  return () => viewport.removeEventListener("change", onChange);
}

type TwitchPanelProps = { source: IntermissionStream; ongoingStream: IntermissionStream };

function TwitchControls({ source, ongoingStream, roomForVideo }: TwitchPanelProps & { roomForVideo: boolean }) {
  const key = obsTwitchSettingsKey(source, new URLSearchParams(location.search).get("tournament"));
  const [settings, setSettings] = useState(() => {
    try { return readObsTwitchSettings(window.localStorage.getItem(key)); }
    catch { return emptyObsTwitchSettings; }
  });
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const channelInput = useRef<HTMLInputElement>(null);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  const toggleMenu = useCallback(() => {
    if (menuOpen) { closeMenu(); return; }
    setDraft(settings);
    setError("");
    setMenuOpen(true);
  }, [closeMenu, menuOpen, settings]);

  useEffect(() => {
    if (menuOpen) channelInput.current?.focus({ preventScroll: true });
  }, [menuOpen]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && menuOpen) {
        event.preventDefault();
        closeMenu();
        return;
      }
      const isMenuKey = event.code === "KeyM" || event.key.toLowerCase() === "m";
      if (!isMenuKey || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input:not([type=checkbox]), textarea, select"))) return;
      event.preventDefault();
      toggleMenu();
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [closeMenu, menuOpen, toggleMenu]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const channel = twitchChannel(draft.channel);
    if (!channel && (draft.visible || draft.channel.trim())) {
      setError("Enter a Twitch channel name or a link to the channel.");
      return;
    }
    const next = { channel: channel ?? "", visible: draft.visible };
    setSettings(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); }
    catch { /* The current OBS session can still use the selection. */ }
    closeMenu();
  }

  return <>
    {settings.visible && roomForVideo ? <figure className="obs-lineup-twitch">
      <figcaption>Stream {ongoingStream} on Twitch</figcaption>
      <iframe title={`Stream ${ongoingStream} Twitch player for ${settings.channel}`} src={obsTwitchPlayerUrl(settings.channel, location.hostname)}
        referrerPolicy="origin" allow="autoplay; fullscreen" allowFullScreen />
    </figure> : null}
    <button type="button" ref={trigger} className="obs-lineup-menu-trigger" aria-controls="obs-lineup-menu"
      aria-expanded={menuOpen} aria-keyshortcuts="M" onClick={toggleMenu}>Twitch settings <kbd aria-hidden="true">M</kbd></button>
    <dialog id="obs-lineup-menu" open={menuOpen} className="obs-lineup-menu" aria-labelledby="obs-lineup-menu-title">
      <form onSubmit={save}>
        <h2 id="obs-lineup-menu-title">Twitch video</h2>
        <label className="obs-lineup-channel">Twitch channel for Stream {ongoingStream}
          <input ref={channelInput} name="channel" value={draft.channel} onChange={(event) => setDraft({ ...draft, channel: event.target.value })}
            aria-invalid={Boolean(error)} autoComplete="off" spellCheck={false} maxLength={200} />
        </label>
        <label className="obs-lineup-toggle">
          <input type="checkbox" checked={draft.visible} onChange={(event) => setDraft({ ...draft, visible: event.target.checked })} />
          Show Twitch video
        </label>
        {!roomForVideo ? <small>Use an OBS Browser Source of at least 1000 × 720 for the Twitch player.</small> : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="obs-lineup-menu-actions">
          <button type="submit">Apply</button>
          <button type="button" onClick={closeMenu}>Close</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function ObsTwitchPanel({ source, ongoingStream }: TwitchPanelProps) {
  const viewport = useSyncExternalStore(subscribeViewport, browserViewport, serverViewport);
  return viewport ? <TwitchControls key={source} source={source} ongoingStream={ongoingStream} roomForVideo={viewport === "video"} /> : null;
}
