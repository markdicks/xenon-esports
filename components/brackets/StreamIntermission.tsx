"use client";

import Image from "next/image";
import { useState } from "react";
import { collaboratorsForEvent } from "@/data/collaborations";
import type { IntermissionMatchup } from "@/lib/stream-intermission";
import { formatCountdown, useStreamCountdown } from "./StreamCountdown";

function Team({ team, score, showScore }: { team: IntermissionMatchup["teams"][number]; score: number | null; showScore: boolean }) {
  const [missing, setMissing] = useState(false);
  const initials = team.name.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return <div className="obs-intermission-team">
    <div className="obs-intermission-team-logo" aria-hidden="true">
      {team.logoUrl && !missing
        ? <Image alt="" src={team.logoUrl} fill sizes="160px" unoptimized loading="eager" onError={() => setMissing(true)} />
        : <span>{team.logoUrl ? initials : "—"}</span>}
    </div>
    <strong>{team.name}</strong>
    {showScore ? <span className="obs-intermission-score" aria-label={score === null ? "Series score pending" : `Series score ${score}`}>{score ?? "–"}</span> : null}
  </div>;
}

export function StreamIntermission() {
  const { details, seconds } = useStreamCountdown("intermission");
  const matchup = details?.matchup;
  const partner = details ? collaboratorsForEvent(details.eventId)[0] : null;
  const showScore = Boolean(matchup && (matchup.score.a !== null || matchup.score.b !== null));
  return <main className="obs-overlay obs-intermission" aria-label="Intermission">
    <header className="obs-intermission-header">
      <div><p>{details?.rehearsal ? "Test tournament" : "Xenon Esports"}</p><h1>{details?.title ?? "Intermission"}</h1></div>
      <div className="obs-intermission-clock">
        <p>{seconds !== null && seconds > 0 ? "Next match in" : "Intermission"}</p>
        {seconds !== null && seconds > 0 ? <strong role="timer" aria-label="Time until the next match">{formatCountdown(seconds)}</strong>
          : <strong>{matchup?.status === "between-maps" ? "Between maps" : "Back shortly"}</strong>}
      </div>
    </header>
    <div className="obs-intermission-grid">
      <div className="obs-intermission-art">
        <Image alt="" src={partner?.streamArtwork ?? partner?.artwork ?? "/branding/socials-banner.webp"} fill sizes="65vw" unoptimized />
        <p>{partner ? `Xenon × ${partner.shortName}` : "Xenon Esports"}</p>
      </div>
      <section className="obs-intermission-match" aria-label="Matchup">
        {matchup ? <>
          <header><p>{matchup.status === "between-maps" ? "Current series" : "Up next"} · BO{matchup.bestOf}</p><h2>{matchup.label}</h2>
            {matchup.map ? <p>Map {matchup.map.number} · {matchup.map.name}</p> : null}
          </header>
          <Team key={`a-${matchup.teams[0].logoUrl ?? matchup.teams[0].name}`} team={matchup.teams[0]} score={matchup.score.a} showScore={showScore} />
          <span className="obs-intermission-versus">VS</span>
          <Team key={`b-${matchup.teams[1].logoUrl ?? matchup.teams[1].name}`} team={matchup.teams[1]} score={matchup.score.b} showScore={showScore} />
        </> : <h2>Waiting for the next matchup</h2>}
      </section>
    </div>
  </main>;
}
