"use client";

import Image from "next/image";
import { useState } from "react";
import type { IntermissionMatchup, IntermissionStream } from "@/lib/stream-intermission";
import { formatCountdown, useStreamCountdown } from "./StreamCountdown";

function Team({ team }: { team: IntermissionMatchup["teams"][number] }) {
  const [missing, setMissing] = useState(false);
  const initials = team.name.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return <div className="obs-intermission-team">
    <div className="obs-intermission-team-logo" aria-hidden="true">
      {team.logoUrl && !missing
        ? <Image alt="" src={team.logoUrl} fill sizes="24vmin" unoptimized loading="eager" onError={() => setMissing(true)} />
        : <span>{team.logoUrl ? initials : "—"}</span>}
    </div>
    <strong>{team.name}</strong>
  </div>;
}

export function StreamIntermission({ stream }: { stream?: IntermissionStream }) {
  const { details, seconds } = useStreamCountdown("intermission", stream);
  const matchup = details?.matchup;
  const score = matchup && (matchup.score.a !== null || matchup.score.b !== null) ? matchup.score : null;
  const label = stream ? `Stream ${stream}` : "Intermission";
  return <main className="obs-overlay obs-intermission" data-stream={stream} aria-label={stream ? `${label} intermission` : label}>
    <header className="obs-intermission-header">
      <div><p>{label}{details?.rehearsal ? " · Test tournament" : ""}</p><h1>{details?.title ?? "Xenon Esports"}</h1></div>
      <div className="obs-intermission-clock">
        <p>{seconds !== null && seconds > 0 ? "Next match in" : "Intermission"}</p>
        {seconds !== null && seconds > 0 ? <strong role="timer" aria-label="Time until the next match">{formatCountdown(seconds)}</strong>
          : <strong>{matchup?.status === "between-maps" ? "Between maps" : "Back shortly"}</strong>}
      </div>
    </header>
    <section className="obs-intermission-match" aria-label="Matchup">
      {matchup ? <>
        <header className="obs-intermission-round">
          <p>{matchup.status === "between-maps" ? "Current series" : "Up next"} · Best of {matchup.bestOf}</p>
          <h2>{matchup.label}</h2>
          {matchup.map ? <p>Map {matchup.map.number} · {matchup.map.name}</p> : null}
        </header>
        <div className="obs-intermission-teams">
          <Team key={`a-${matchup.teams[0].logoUrl ?? matchup.teams[0].name}`} team={matchup.teams[0]} />
          <div className="obs-intermission-versus">
            {score ? <><p>Series score</p><strong aria-label={`${matchup.teams[0].name} ${score.a ?? "pending"}, ${matchup.teams[1].name} ${score.b ?? "pending"}`}>{score.a ?? "–"} : {score.b ?? "–"}</strong></> : <strong>VS</strong>}
          </div>
          <Team key={`b-${matchup.teams[1].logoUrl ?? matchup.teams[1].name}`} team={matchup.teams[1]} />
        </div>
      </> : <h2 className="obs-intermission-waiting">Waiting for the next matchup</h2>}
    </section>
  </main>;
}
