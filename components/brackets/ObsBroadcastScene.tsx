"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { ObsScene } from "@/lib/obs-scenes";
import type { IntermissionMatchup, IntermissionResult } from "@/lib/stream-intermission";
import type { VetoSummary } from "@/lib/tournament-veto";
import { formatCountdown, useStreamCountdown } from "./useStreamCountdown";

type StreamTeam = IntermissionMatchup["teams"][number];

export function Team({ team, winner }: { team: StreamTeam; winner?: boolean }) {
  const [missing, setMissing] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!missing || !team.logoUrl) return;
    const timer = window.setTimeout(() => {
      setRetry((value) => value + 1);
      setMissing(false);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [missing, team.logoUrl]);
  const initials = team.name.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return <div className="obs-pack-team" data-winner={winner || undefined}>
    <div className="obs-pack-mark" aria-hidden="true">
      {team.logoUrl && !missing
        ? <Image alt="" src={retry ? `${team.logoUrl}&retry=${retry}` : team.logoUrl} fill sizes="24vmin" unoptimized loading="eager" onError={() => setMissing(true)} />
        : <span>{team.logoUrl ? initials : "—"}</span>}
    </div>
    <strong>{team.name}</strong>
    {winner ? <span className="obs-pack-winner">Winner</span> : null}
  </div>;
}

export function SeriesScore({ match }: { match: IntermissionMatchup | IntermissionResult }) {
  const { a, b } = match.score;
  if (a === null && b === null) return <span className="obs-pack-score">VS</span>;
  return <span className="obs-pack-score" role="group" aria-label={`Series score. ${match.teams[0].name} ${a ?? "pending"}. ${match.teams[1].name} ${b ?? "pending"}.`}>
    {a ?? "–"}<i aria-hidden="true">:</i>{b ?? "–"}
  </span>;
}

const vetoPhaseLabel = { ready: "Waiting for captains", ban: "Map bans", rank: "Map preferences", agents: "Agent bans",
  sides: "Choosing starting sides", complete: "Veto complete", playing: "Map order confirmed", canceled: "Veto closed" };

function VetoProgress({ veto }: { veto?: VetoSummary | null }) {
  if (!veto) return <p className="obs-pack-round">Waiting for the match veto</p>;
  return <section className="obs-pack-veto" aria-label="Veto progress">
    <p className="obs-pack-veto-phase">{vetoPhaseLabel[veto.phase]}</p>
    <ul className="obs-pack-veto-teams">{veto.sides.map((side) => <li key={side.name}>
      <strong>{side.name}</strong>
      <span>{side.ban ? `Banned ${side.ban}` : side.banned ? "Ban submitted" : side.ready ? "Ready" : "Awaiting check-in"}</span>
      {side.picks ? <span>Preferences {side.picks.join(" → ")}</span> : side.ranked ? <span>Preferences submitted</span> : null}
      {side.agents ? <span>Agent bans {side.agents.join(" · ")}</span> : side.agentsSubmitted ? <span>Agent bans submitted</span> : null}
    </li>)}</ul>
    {veto.maps.length ? <ol className="obs-pack-veto-maps" aria-label="Map order">{veto.maps.map((map, index) => {
      const sides = veto.mapOrder?.[index];
      return <li key={map}>{map}{sides?.attack ? <small>{sides.attack} ATK · {sides.defend} DEF</small> : null}</li>;
    })}</ol> : null}
  </section>;
}

export function ObsBroadcastScene({ scene }: { scene: ObsScene }) {
  const { kind, label, stream } = scene;
  const { details, seconds } = useStreamCountdown(kind === "starting" ? "startingSoon" : "intermission", stream);
  const matchup = details?.matchup;
  const result = kind === "result" ? details?.result : null;
  const match = kind === "result" ? result : kind === "intro" || kind === "intermission" || kind === "veto" ? matchup : null;
  const streamLabel = stream ? `Stream ${stream}` : null;
  const corner = [streamLabel, details?.rehearsal ? "Test tournament" : null].filter(Boolean).join(" · ");

  if (kind === "bar") return <main className="obs-pack-bar" data-stream={stream} aria-label={`${streamLabel} gameplay bar`}>
    {matchup ? <div className="obs-pack-lower">
      <Team key={matchup.teams[0].logoUrl ?? matchup.teams[0].name} team={matchup.teams[0]} />
      <div className="obs-pack-bar-score">
        <span>{corner}{matchup.map ? ` · ${matchup.map.name}` : ""}</span>
        <SeriesScore match={matchup} />
      </div>
      <Team key={`b-${matchup.teams[1].logoUrl ?? matchup.teams[1].name}`} team={matchup.teams[1]} />
    </div> : null}
  </main>;

  const headline = kind === "intermission" ? matchup?.status === "between-maps" ? "Between Maps" : "Intermission" : label;
  const showClock = (kind === "starting" || (kind === "intermission" && matchup?.status === "next")) && seconds !== null && seconds > 0;
  const waiting = kind === "result" ? "Waiting for a recorded result" : kind === "intro" || kind === "intermission" ? "Waiting for the next matchup" : null;
  const map = kind !== "result" ? matchup?.map : null;
  return <main className="obs-overlay obs-pack-frame" data-stream={stream} data-scene={kind} aria-label={[streamLabel, label].filter(Boolean).join(" ")}>
    {corner ? <p className="obs-pack-channel">{corner}</p> : null}
    <div className="obs-pack-stage" data-teams={Boolean(match)}>
      {match ? <Team key={`a-${match.teams[0].logoUrl ?? match.teams[0].name}`} team={match.teams[0]} winner={result?.winner === "a"} /> : null}
      <div className="obs-pack-center">
        {kind !== "intermission" && kind !== "veto" ? <Image alt="" src="/branding/logoXE.webp" width={606} height={624} priority className="obs-pack-brand" /> : null}
        <p className="obs-pack-event">{details?.title ?? "Xenon Esports"}</p>
        <h1>{headline}</h1>
        {match ? <p className="obs-pack-round">{match.label} · Best of {match.bestOf}{map ? ` · Map ${map.number} / ${map.name}` : ""}</p> : waiting ? <p className="obs-pack-round">{waiting}</p> : null}
        {kind === "veto" ? <VetoProgress veto={details?.veto} /> : showClock ? <span className="obs-pack-clock" role="timer" aria-label={kind === "starting" ? "Time until the broadcast starts" : "Time until the next match"}>{formatCountdown(seconds)}</span>
          : match ? <SeriesScore match={match} /> : null}
      </div>
      {match ? <Team key={`b-${match.teams[1].logoUrl ?? match.teams[1].name}`} team={match.teams[1]} winner={result?.winner === "b"} /> : null}
    </div>
  </main>;
}
